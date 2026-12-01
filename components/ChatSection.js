import { useEffect, useMemo, useRef, useState } from 'react';
import { FiSend, FiTrash2, FiUsers, FiWifiOff } from 'react-icons/fi';
import { LuEraser, LuPencil } from 'react-icons/lu';
import ScrollPane from './ScrollPane';
import { DOODLE_W as W, DOODLE_H as H, HISTORY, MAX_TEXT, NICK_CHARS, NICK_MAX, NICK_MIN, cleanNick, packDoodle, unpackDoodle } from '../chat/src/protocol.js';

// The doodle chat: one shared room. Its history on the left (newest at the bottom), on the right a nickname,
// a 128x96 one-bit pad to draw on, a line of text. Limits and wire format: chat/src/protocol.js; server: chat/src/chat.js.
// Strings come from `t` (keys under `chat.`, chat/strings.json); `url` defaults to /api/chat on this host.

const INK = [0x33, 0x38, 0x3f];   // --color-ink
const NAMES = ['Comet', 'Pixel', 'Maple', 'Otter', 'Nova', 'Pebble', 'Sprout', 'Biscuit', 'Moss', 'Kiwi', 'Echo', 'Bramble'];
const randomNick = () => `${NAMES[Math.floor(Math.random() * NAMES.length)]}${10 + Math.floor(Math.random() * 90)}`;
// the pad's paper: white, a dot every 16 pixels like the menu's grid
const PAPER = 'bg-white bg-[radial-gradient(circle,#c3c7cd_0.6px,transparent_1px)] bg-[length:16px_16px] bg-[position:-8px_-8px] [image-rendering:pixelated]';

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
    return <img src={src} alt={alt} width={W} height={H} className={`mt-0.5 block rounded-[3px] border border-[#d5d9de] ${PAPER}`} />;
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

export default function ChatSection({ t, url }) {
    const [messages, setMessages] = useState([]);
    const [online, setOnline] = useState(0);
    const [notice, setNotice] = useState(null);   // the room's last "no", for a few seconds
    const [said, setSaid] = useState('');         // the latest message from someone else, for screen readers
    const [nick, setNick] = useState('');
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
        if (m.type === 'hello') { stick.current = true; setMessages(m.messages); }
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

    // the nickname is remembered on this device; a new visitor gets a random one
    useEffect(() => {
        let saved = '';
        try { saved = cleanNick(localStorage.getItem('ds-chat-nick') ?? ''); } catch {}
        const next = saved.length >= NICK_MIN ? saved : randomNick();
        setNick(next);
        try { localStorage.setItem('ds-chat-nick', next); } catch {}
    }, []);
    const keepNick = () => {
        const clean = cleanNick(nick), next = clean.length >= NICK_MIN ? clean : randomNick();
        setNick(next);
        try { localStorage.setItem('ds-chat-nick', next); } catch {}
    };

    // the history sticks to the bottom unless you've scrolled up (the list's parent is ScrollPane's scroller)
    useEffect(() => {
        const pane = list.current.parentElement;
        const onScroll = () => { stick.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24; };
        pane.addEventListener('scroll', onScroll);
        return () => pane.removeEventListener('scroll', onScroll);
    }, []);
    useEffect(() => {
        const pane = list.current.parentElement;
        if (stick.current) pane.scrollTop = pane.scrollHeight;
    }, [messages]);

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

    const ready = state === 'open' && !busy && cleanNick(nick).length >= NICK_MIN && (text.trim() || inked);
    const submit = e => {
        e.preventDefault();
        if (!ready) return;
        pending.current = { ref: Date.now().toString(36), text };
        setBusy(true);
        send({ type: 'post', ref: pending.current.ref, nick: cleanNick(nick), text, doodle: inked ? packDoodle(bits.current) : null });
    };

    const status = state === 'open' ? t('chat.online', { n: online }) : t(`chat.${state}`);
    const shown = notice ?? (state === 'open' ? null : status);
    const toolBtn = (name, Icon) => (
        <button type="button" aria-pressed={tool === name} aria-label={t(`chat.${name}`)} onClick={() => setTool(name)}
            className="ds-btn aria-pressed:border-[var(--ds-ink)] aria-pressed:text-[var(--ds-ink)] aria-pressed:shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)] aria-pressed:[background:linear-gradient(#d3d6da,#fff)]">
            <Icon size={12} strokeWidth={2.5} aria-hidden="true" />
        </button>
    );

    return (
        <div className="flex h-full min-h-0 flex-1">
            <ScrollPane>
                <ol ref={list} aria-label={t('chat.history')} className="flex min-h-full flex-col justify-end gap-1 p-1.5">
                    {messages.length === 0 && <li className="m-auto px-2 text-center text-[11px] font-bold text-muted">{state === 'open' ? t('chat.empty') : status}</li>}
                    {messages.map(m => (
                        <li key={m.id} className={`ds-card settle px-1.5 py-1 ${mine.current.has(m.id) ? 'border-[var(--ds-accent)]' : ''}`}>
                            <p className="flex items-baseline gap-1 leading-tight">
                                <span className="pixel min-w-0 truncate text-[12px] text-[var(--ds-ink)]">{m.nick}</span>
                                <time dateTime={new Date(m.ts).toISOString()} className="num ml-auto shrink-0 text-[10px] font-bold text-muted">{clock(m.ts)}</time>
                            </p>
                            {m.text && <p className="text-[11px] font-semibold leading-snug [overflow-wrap:anywhere]">{m.text}</p>}
                            {m.doodle && <Doodle data={m.doodle} alt={t('chat.doodle_by', { nick: m.nick })} />}
                        </li>
                    ))}
                </ol>
            </ScrollPane>
            <p aria-live="polite" className="visually-hidden">{said}</p>

            <form onSubmit={submit} className="flex w-[142px] shrink-0 flex-col justify-center gap-1 border-l border-[#c9cdd2] bg-white/70 p-1.5">
                <div className="flex items-center gap-1">
                    <input value={nick} onChange={e => setNick(e.target.value.replace(NICK_CHARS, '').slice(0, NICK_MAX))} onBlur={keepNick}
                        aria-label={t('chat.nick')} maxLength={NICK_MAX} autoComplete="off" spellCheck={false}
                        className="pixel h-[18px] min-w-0 flex-1 rounded-[3px] border border-[#9ea3aa] bg-white px-1 text-[12px] text-[var(--ds-ink)]" />
                    <span className="ds-chip pixel shrink-0 gap-0.5 text-[11px] text-[#3c4148]">
                        {state === 'open' ? <FiUsers size={9} strokeWidth={3} aria-hidden="true" /> : state === 'offline' ? <FiWifiOff size={9} strokeWidth={3} aria-hidden="true" /> : <span aria-hidden="true" className="blink">·</span>}
                        <span aria-hidden="true" className="num">{state === 'open' ? online : ''}</span>
                        <span className="visually-hidden">{status}</span>
                    </span>
                </div>

                <div className="relative rounded-[3px] border border-[#9ea3aa]">
                    <canvas ref={canvas} width={W} height={H} role="img" aria-label={t('chat.canvas')}
                        className={`block h-[96px] w-[128px] cursor-crosshair touch-none rounded-[2px] ${PAPER}`} />
                    <p role="status" className="pointer-events-none absolute inset-x-1 top-1 text-center">
                        {shown && <span className="settle inline-block rounded-[3px] border border-[#9ea3aa] bg-white/90 px-1 text-[10px] font-bold leading-4 text-[#3a4048]">{shown}</span>}
                    </p>
                </div>

                <div role="group" aria-label={t('chat.tools')} className="flex items-center gap-1">
                    {toolBtn('pen', LuPencil)}
                    {toolBtn('eraser', LuEraser)}
                    <button type="button" onClick={wipe} disabled={!inked} aria-label={t('chat.clear')} className="ds-btn disabled:opacity-50">
                        <FiTrash2 size={11} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                    <span aria-hidden="true" className="num ml-auto text-[10px] font-bold text-muted">{MAX_TEXT - text.length}</span>
                </div>

                <div className="flex gap-1">
                    <input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_TEXT} placeholder={t('chat.placeholder')}
                        aria-label={t('chat.message')} enterKeyHint="send" autoComplete="off"
                        className="h-5 min-w-0 flex-1 rounded-[3px] border border-[#6f757d] bg-white px-1 text-[11px] font-semibold" />
                    <button type="submit" disabled={!ready} aria-label={t('chat.send')} className="ds-btn disabled:opacity-50">
                        <FiSend size={11} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                </div>
            </form>
        </div>
    );
}
