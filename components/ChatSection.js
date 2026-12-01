import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiSend, FiTrash2, FiUsers, FiWifiOff } from 'react-icons/fi';
import { LuEraser, LuPencil } from 'react-icons/lu';
import useTranslation from '../i18n';
import ScrollPane from './ScrollPane';
import { DOODLE_W as W, DOODLE_H as H, HISTORY, MAX_TEXT, NICK_MIN, packDoodle, unpackDoodle } from '../chat/src/protocol.js';

// The doodle chat: one shared room. On the top screen (`top`, an element the page gives) its history, newest at the
// bottom; here, a 128x96 one-bit sheet drawn at 1.5x, a line of text, and who you post as: `nick` (set in the themes
// view) and your country (the room's, from Cloudflare). Limits and wire format: chat/src/protocol.js; server:
// chat/src/chat.js. Strings come from `t` (keys under `chat.`, chat/strings.json); `url` defaults to /api/chat on this host.

const INK = [0x33, 0x38, 0x3f];   // --color-ink
// the sheet's paper: white, a dot every 16 of its pixels like the menu's grid
const PAPER = 'bg-white bg-[radial-gradient(circle,#c3c7cd_0.6px,transparent_1px)] [image-rendering:pixelated]';

// a country's flag (two regional-indicator letters) and its name in the page's language
const flag = cc => String.fromCodePoint(...[...cc].map(c => 0x1f1a5 + c.charCodeAt(0)));
const countries = {};
const country = (cc, lang) => {
    try { return (countries[lang] ??= new Intl.DisplayNames([lang], { type: 'region' })).of(cc); } catch { return cc; }
};
function From({ cc, lang, t }) {
    return <span role="img" aria-label={cc ? country(cc, lang) : t('chat.nowhere')} title={cc ? country(cc, lang) : t('chat.nowhere')} className="shrink-0 text-[12px] leading-none">{cc ? flag(cc) : '🏳️'}</span>;
}
// each name gets its own colour, dark enough to read on white
const hue = nick => [...nick].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

// a doodle's bits onto a canvas: ink where set, transparent elsewhere
function paint(canvas, bits) {
    const ctx = canvas.getContext('2d'), img = ctx.createImageData(W, H);
    bits.forEach((on, i) => { if (on) img.data.set([...INK, 255], i * 4); });
    ctx.putImageData(img, 0, 0);
}

function Doodle({ data, alt }) {
    const src = useMemo(() => {
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        paint(canvas, unpackDoodle(data));
        return canvas.toDataURL();
    }, [data]);
    return <img src={src} alt={alt} width={W} height={H} className={`block shrink-0 rounded-[3px] border border-[#d5d9de] bg-[length:16px_16px] bg-[position:-8px_-8px] ${PAPER}`} />;
}

// today's messages show the time, older ones the day
const clock = ts => {
    const d = new Date(ts);
    return d.toLocaleString([], new Date().toDateString() === d.toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' });
};

// The room's socket: 'connecting' | 'open' | 'offline'. Reconnects with backoff (1 s doubling to 30 s, jittered);
// a ping every 25 s keeps the line up, and one left unanswered by the next drops it. Events go to onEvent, plus
// {type: 'offline'} when the line drops.
function useRoom(url, onEvent) {
    const [state, setState] = useState('connecting');
    const socket = useRef(null);
    const handler = useRef(onEvent);
    handler.current = onEvent;

    useEffect(() => {
        const target = url ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/chat`;
        let ws, retry, ping, tries = 0, waiting = false, gone = false;
        const drop = () => {
            clearInterval(ping);
            if (ws) { ws.onclose = ws.onmessage = null; ws.close(); }
            ws = socket.current = null;
            if (gone) return;
            setState('offline');
            handler.current({ type: 'offline' });
            retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++) * (0.5 + Math.random() / 2));
        };
        const connect = () => {
            setState('connecting');
            try { ws = new WebSocket(target); } catch { return drop(); }
            waiting = false;
            ws.onclose = drop;
            ws.onmessage = e => {
                if (e.data === 'pong') { waiting = false; return; }
                let m;
                try { m = JSON.parse(e.data); } catch { return; }
                if (m.type === 'hello') { tries = 0; socket.current = ws; setState('open'); }
                handler.current(m);
            };
            ping = setInterval(() => {
                if (ws?.readyState !== 1) return;
                if (waiting) return drop();
                waiting = true;
                ws.send('ping');
            }, 25_000);
        };
        connect();
        return () => { gone = true; clearTimeout(retry); drop(); };
    }, [url]);

    return [state, data => socket.current?.send(JSON.stringify(data))];
}

export default function ChatSection({ t, nick, top, url }) {
    const { lang } = useTranslation('index');
    const [messages, setMessages] = useState([]);
    const [online, setOnline] = useState(0);
    const [you, setYou] = useState(null);         // your country, as the room sees it
    const [notice, setNotice] = useState(null);   // the room's last "no", for a few seconds
    const [said, setSaid] = useState('');         // the latest message from someone else, for screen readers
    const [text, setText] = useState('');
    const [tool, setTool] = useState('pen');
    const [inked, setInked] = useState(false);
    const [busy, setBusy] = useState(false);      // a post is out, waiting for the room
    const pending = useRef(null), mine = useRef(new Set()), bits = useRef(new Uint8Array(W * H));
    const canvas = useRef(null), list = useRef(null), stick = useRef(true);

    const wipe = () => {
        bits.current.fill(0);
        paint(canvas.current, bits.current);
        setInked(false);
    };

    const [state, send] = useRoom(url, m => {
        if (m.type === 'hello') { stick.current = true; setMessages(m.messages); setYou(m.cc ?? null); }
        if (m.type === 'msg') {
            const { message } = m;
            if (m.ref && m.ref === pending.current?.ref) {
                const sent = pending.current.text;
                mine.current.add(message.id);
                pending.current = null;
                setBusy(false);
                setText(now => (now === sent ? '' : now));   // unless you've started the next one
                wipe();
                stick.current = true;
            } else setSaid(message.text ? t('chat.said', { nick: message.nick, text: message.text }) : t('chat.doodle_by', { nick: message.nick }));
            setMessages(list => [...list, message].slice(-HISTORY));
        }
        if (m.type === 'delete') setMessages(list => list.filter(x => x.id !== m.id));
        if (m.type === 'clear') setMessages([]);
        if (m.type === 'online') setOnline(m.n);
        if (m.type === 'error') {
            if (m.ref === pending.current?.ref) { pending.current = null; setBusy(false); }
            setNotice(t(`chat.error_${['rate', 'nick', 'empty', 'rude'].includes(m.code) ? m.code : 'invalid'}`, { s: m.retry }));
        }
        if (m.type === 'offline') { pending.current = null; setBusy(false); }
    });

    useEffect(() => {
        if (!notice) return;
        const id = setTimeout(() => setNotice(null), 4000);
        return () => clearTimeout(id);
    }, [notice]);

    // the history sticks to the bottom unless you've scrolled up (the list's parent is ScrollPane's scroller). It's on
    // the top screen, there once the page has given its element
    useEffect(() => {
        const pane = list.current?.parentElement;
        if (!pane) return;
        const onScroll = () => { stick.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24; };
        pane.addEventListener('scroll', onScroll);
        return () => pane.removeEventListener('scroll', onScroll);
    }, [top]);
    useEffect(() => {
        const pane = list.current?.parentElement;
        if (pane && stick.current) pane.scrollTop = pane.scrollHeight;
    }, [messages, top]);

    // drawing: pen 2x2, eraser 6x6, stamped along the segment between two pointer events. offsetX/Y are in the
    // canvas' own box (through the console's 3D transform) but in zoomed pixels, while offsetWidth isn't: Handheld
    // zooms the screen, so the size is scaled by the zoom of the canvas and its ancestors
    useEffect(() => {
        const el = canvas.current;
        let last = null, size = [W, H];
        const at = e => [Math.floor((e.offsetX * W) / size[0]), Math.floor((e.offsetY * H) / size[1])];
        const [from, to, value] = tool === 'pen' ? [0, 2, 1] : [-3, 3, 0];
        const stamp = (x, y) => {
            for (let j = Math.max(0, y + from); j < Math.min(H, y + to); j++) {
                for (let i = Math.max(0, x + from); i < Math.min(W, x + to); i++) bits.current[j * W + i] = value;
            }
        };
        const stroke = e => {
            const [x, y] = at(e), [x0, y0] = last ?? [x, y];
            const n = Math.max(Math.abs(x - x0), Math.abs(y - y0), 1);
            for (let k = 0; k <= n; k++) stamp(Math.round(x0 + ((x - x0) * k) / n), Math.round(y0 + ((y - y0) * k) / n));
            last = [x, y];
            paint(el, bits.current);
        };
        const down = e => {
            if (e.button !== 0) return;
            e.preventDefault();
            el.setPointerCapture(e.pointerId);
            let zoom = 1;
            for (let n = el; n; n = n.parentElement) zoom *= parseFloat(getComputedStyle(n).zoom) || 1;
            size = [el.offsetWidth * zoom, el.offsetHeight * zoom];
            last = null;
            stroke(e);
        };
        const move = e => { if (last) stroke(e); };
        const up = () => {
            if (!last) return;
            last = null;
            setInked(bits.current.some(Boolean));
        };
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        return () => {
            el.removeEventListener('pointerdown', down);
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
        };
    }, [tool]);

    const ready = state === 'open' && !busy && nick.length >= NICK_MIN && (text.trim() || inked);
    const submit = e => {
        e.preventDefault();
        if (!ready) return;
        pending.current = { ref: Date.now().toString(36), text };
        setBusy(true);
        send({ type: 'post', ref: pending.current.ref, nick, text, doodle: inked ? packDoodle(bits.current) : null });
    };

    const status = state === 'open' ? t('chat.online', { n: online }) : t(`chat.${state}`);
    const shown = notice ?? (state === 'open' ? null : status);
    const toolBtn = (name, Icon) => (
        <button type="button" aria-pressed={tool === name} aria-label={t(`chat.${name}`)} title={t(`chat.${name}`)} onClick={() => setTool(name)}
            className="ds-btn h-7 aria-pressed:border-[var(--ds-ink)] aria-pressed:text-[var(--ds-ink)] aria-pressed:shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)] aria-pressed:[background:linear-gradient(#d3d6da,#fff)]">
            <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
        </button>
    );

    const history = (
        <ScrollPane>
            <ol ref={list} aria-label={t('chat.history')} className="flex min-h-full flex-col justify-end gap-1 p-1.5">
                {messages.length === 0 && <li className="m-auto px-2 text-center text-[12px] font-bold text-muted">{state === 'open' ? t('chat.empty') : status}</li>}
                {messages.map(m => (
                    <li key={m.id} className={`ds-card settle px-1.5 py-1 ${mine.current.has(m.id) ? 'border-[var(--ds-accent)]' : ''}`}>
                        <p className="flex items-center gap-1 leading-tight">
                            <From cc={m.cc} lang={lang} t={t} />
                            <span className="pixel min-w-0 truncate text-[12px]" style={{ color: `hsl(${hue(m.nick)} 60% 30%)` }}>{m.nick}</span>
                            <time dateTime={new Date(m.ts).toISOString()} className="num ml-auto shrink-0 text-[10px] font-bold text-muted">{clock(m.ts)}</time>
                        </p>
                        {(m.text || m.doodle) && (
                            <div className="mt-0.5 flex items-start gap-1.5">
                                {m.doodle && <Doodle data={m.doodle} alt={t('chat.doodle_by', { nick: m.nick })} />}
                                {m.text && <p className="min-w-0 text-[12px] font-semibold leading-snug [overflow-wrap:anywhere]">{m.text}</p>}
                            </div>
                        )}
                    </li>
                ))}
            </ol>
        </ScrollPane>
    );

    // the sheet, its tools on the left, who you are and Send on the right, the line of text under them
    return (
        <>
            {top && createPortal(history, top)}
            <p aria-live="polite" className="visually-hidden">{said}</p>

            <form onSubmit={submit} className="grid min-h-0 flex-1 grid-cols-[28px_194px_minmax(0,1fr)] content-center gap-x-1.5 gap-y-1 px-2 py-1">
                <div role="group" aria-label={t('chat.tools')} className="flex flex-col gap-1">
                    {toolBtn('pen', LuPencil)}
                    {toolBtn('eraser', LuEraser)}
                    <button type="button" onClick={wipe} disabled={!inked} aria-label={t('chat.clear')} title={t('chat.clear')} className="ds-btn h-7 disabled:opacity-50">
                        <FiTrash2 size={12} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                </div>

                <div className="relative rounded-[3px] border border-[#9ea3aa] shadow-[0_1px_0_#fff]">
                    <canvas ref={canvas} width={W} height={H} role="img" aria-label={t('chat.canvas')}
                        className={`block h-[144px] w-[192px] cursor-crosshair touch-none rounded-[2px] bg-[length:24px_24px] bg-[position:-12px_-12px] ${PAPER}`} />
                    <p role="status" className="pointer-events-none absolute inset-x-1 top-1 text-center">
                        {shown && <span className="settle inline-block rounded-[3px] border border-[#9ea3aa] bg-white/90 px-1 text-[10px] font-bold leading-4 text-[#3a4048]">{shown}</span>}
                    </p>
                </div>

                <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-[10px] font-bold leading-tight text-muted">{t('chat.you')}</p>
                    <p title={t('chat.rename')} className="flex min-w-0 items-start gap-1 leading-tight">
                        <From cc={you} lang={lang} t={t} />
                        <span className="pixel min-w-0 text-[12px] [overflow-wrap:anywhere]" style={{ color: nick ? `hsl(${hue(nick)} 60% 30%)` : undefined }}>{nick || '…'}</span>
                    </p>
                    <span className="ds-chip pixel mt-0.5 self-start gap-0.5 text-[11px] text-[#3c4148]">
                        {state === 'open' ? <FiUsers size={9} strokeWidth={3} aria-hidden="true" /> : state === 'offline' ? <FiWifiOff size={9} strokeWidth={3} aria-hidden="true" /> : <span aria-hidden="true" className="blink">·</span>}
                        <span aria-hidden="true" className="num">{state === 'open' ? online : ''}</span>
                        <span className="visually-hidden">{status}</span>
                    </span>
                    <button type="submit" disabled={!ready} className="ds-btn pixel mt-auto h-9 flex-col gap-0 text-[12px] disabled:opacity-50">
                        <FiSend size={13} strokeWidth={2.5} aria-hidden="true" />{t('chat.send')}
                    </button>
                </div>

                <div className="col-span-2 col-start-2 flex items-center gap-1">
                    <input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_TEXT} placeholder={t('chat.placeholder')}
                        aria-label={t('chat.message')} enterKeyHint="send" autoComplete="off"
                        className="h-[22px] min-w-0 flex-1 rounded-[3px] border border-[#6f757d] bg-white px-1.5 text-[12px] font-semibold focus:border-[var(--ds-ink)] focus:outline-none focus:shadow-[0_0_0_1px_var(--ds-accent)]" />
                    <span aria-hidden="true" className="num w-6 shrink-0 text-right text-[10px] font-bold text-muted">{MAX_TEXT - text.length}</span>
                </div>
            </form>
        </>
    );
}
