import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FiCopy, FiInbox, FiSend, FiTrash2 } from 'react-icons/fi';
import { LuEraser, LuPencil } from 'react-icons/lu';
import useTranslation from '../i18n';
import ScrollPane from './ScrollPane';
import { DOODLE_W as W, DOODLE_H as H, HISTORY, MAX_MS, MAX_POINTS, MAX_TEXT, NICK_MIN, TOP, bitmap, encodePoints, rasterize, trace } from '../chat/src/protocol.js';

// The doodle chat: one shared room. On the top screen (`top`, an element the page gives) its history, newest at the
// bottom, each message a ruled note with the sender's name and flag on a tab; here, the sheet: ruled, 128x96 pixels at
// 2x, its first line for text (the rows under it can't be drawn on), tools on the left (the pen, tapped again, turns
// rainbow, as on a DSi), Send / copy / clear on the right. A doodle is its strokes (chat/src/protocol.js: `trace` draws
// them, here and in the room), so one that arrives is drawn stroke by stroke, as if there and then. The name (`nick`) is
// set in the themes view; the country is the room's (Cloudflare). Server: chat/src/chat.js. Strings: `t`, keys under
// `chat.` (chat/strings.json); `url` defaults to /api/chat on this host.

const INK = [0x33, 0x38, 0x3f];   // --color-ink
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';   // globals.css --ease: a drawing lifting off the sheet, or coming onto it
// pen and eraser nibs, in doodle pixels
const SIZES = { pen: { thin: 1, thick: 2 }, eraser: { thin: 4, thick: 8 } };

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

// a pixel's colour: the ink, or a hue of the rainbow pen (full, a little light, so it shows on white)
const rgb = hue => {
    if (hue === null) return INK;
    const f = n => { const k = (n + hue / 30) % 12; return Math.round(255 * (0.55 - 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
};
// where a stroke passes in an ImageData whose top row is the sheet's row `dy`: ink or a hue for the pen, clear for the eraser
const plotter = (img, dy) => (x, y, on, hue) => {
    if (y < dy) return;
    const i = ((y - dy) * W + x) * 4;
    if (on) img.data.set([...rgb(hue), 255], i); else img.data[i + 3] = 0;
};
// the strokes onto a canvas (the sheet, H tall, or a note, H - TOP: its first line isn't shown), the first `points` of them
function paint(canvas, strokes, points) {
    const ctx = canvas.getContext('2d'), img = ctx.createImageData(W, canvas.height);
    rasterize(strokes, plotter(img, H - canvas.height), points);
    ctx.putImageData(img, 0, 0);
}

// when each stroke was drawn, [start, end] in ms from the doodle's first: as recorded (a, m), but no pause between two
// strokes longer than GAP (a doodle left half done for a minute doesn't stand still that long); for one without, a
// steady pace with a pause between strokes
const GAP = 400;
const spans = strokes => {
    let end = 0, was = 0;   // where the last stroke ended: replayed, and as recorded
    return strokes.map(s => {
        const rec = s.a !== undefined;
        const start = end + (rec ? Math.min(GAP, Math.max(0, s.a - was)) : 150);
        end = start + (rec ? s.m : (s.p.length / 3) * 6);
        if (rec) was = s.a + s.m;
        return [start, end];
    });
};
const REPLAY_MAX = 6000;   // a doodle that took longer is replayed faster
const replayMs = strokes => Math.max(300, Math.min(REPLAY_MAX, spans(strokes).at(-1)?.[1] ?? 0));
// the points drawn `at` ms into the doodle
const drawnBy = (strokes, times, at) => {
    let n = 0;
    for (let i = 0; i < strokes.length; i++) {
        const [start, end] = times[i], pts = strokes[i].p.length / 3;
        if (at >= end) { n += pts; continue; }
        if (at > start) n += Math.ceil((pts * (at - start)) / (end - start));
        break;
    }
    return n;
};

// a message's doodle below its first line, at 1.5x, on the note's own ruling; `live` (one that has just arrived, or one of
// the last on connect): drawn there and then, as it was drawn (at most REPLAY_MAX, faster if it took longer), after `delay` ms
function Doodle({ strokes, live, delay = 0, alt }) {
    const ref = useRef(null), finish = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!live || matchMedia('(prefers-reduced-motion: reduce)').matches) return paint(el, strokes);
        const times = spans(strokes), total = times.at(-1)[1], ms = replayMs(strokes);
        let t0 = performance.now() + delay, raf, shown = -1;
        // a press on it shows the rest of it at once
        finish.current = () => { t0 = -Infinity; };
        const tick = now => {
            const done = Math.max(0, Math.min(1, (now - t0) / ms)), n = done ? drawnBy(strokes, times, done * total) : 0;
            if (n !== shown) { shown = n; paint(el, strokes, n); }   // (only when there's more of it)
            if (done < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => { cancelAnimationFrame(raf); finish.current = null; };
    }, [strokes, live, delay]);
    return <canvas ref={ref} onPointerDown={() => finish.current?.()} width={W} height={H - TOP} role="img" aria-label={alt} className="block h-[126px] w-[192px] [image-rendering:pixelated]" />;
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
    const [notice, setNotice] = useState(null);   // the room's last "no", for a few seconds
    const [said, setSaid] = useState('');         // the latest message from someone else, for screen readers
    const [text, setText] = useState('');
    const [tool, setTool] = useState('pen');
    const [size, setSize] = useState('thin');
    const [rainbow, setRainbow] = useState(false);   // the pen, tapped again
    const [inked, setInked] = useState(false);
    const [busy, setBusy] = useState(false);      // a post is out, waiting for the room
    const pending = useRef(null), mine = useRef(new Set()), strokes = useRef([]), origin = useRef(null);   // the sheet's strokes, and when its doodle began
    const fresh = useRef(new Map());   // doodles drawn live, id -> delay: those that arrive while here (not yours), and the last few on connect, one after another, newest first
    const greeted = useRef(false);   // the first hello's come (a reconnect replays nothing)
    const canvas = useRef(null), list = useRef(null), stick = useRef(true);
    const arrived = useRef(false);   // the history's last change is a new message (not the history on connect, a delete)
    const lastShown = useRef('');   // the notice's text, kept while it fades out
    const [cool, setCool] = useState(false);      // just posted: Send rests for the room's gap, instead of being told to slow down
    const api = url ? url.replace(/^ws/, 'http') : '/api/chat';
    // the admin token, if this device has one (ds-chat-admin): a delete button on each message, and a link to the doodles
    // waiting (the review page, signed like the links in the admin's mail: id 0 is the whole queue)
    const [admin, setAdmin] = useState(null), [review, setReview] = useState(null);
    useEffect(() => {
        let token = null;
        try { token = localStorage.getItem('ds-chat-admin'); } catch {}
        setAdmin(token);
        if (!token) return;
        crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
            .then(key => crypto.subtle.sign('HMAC', key, new TextEncoder().encode('review:0')))
            .then(sig => setReview(`${api}?review=0&s=${[...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)}`), () => {});
    }, [api]);
    // a message leaves the way one comes, backwards: it sinks and fades as its room closes and the ones above settle down
    // (a deleted message, from the room or from this page's own delete), then it's out of the list
    const going = useRef(new Set());
    const vanish = id => {
        if (going.current.has(id)) return;
        const el = list.current?.querySelector(`[data-id="${id}"]`), out = () => setMessages(l => l.filter(x => x.id !== id));
        if (!el?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return out();
        going.current.add(id);
        const gap = parseFloat(getComputedStyle(list.current).rowGap) || 0;
        const a = el.animate([{ height: `${el.offsetHeight}px`, marginBottom: '0px', opacity: 1, transform: 'none' }, { height: '0px', marginBottom: `-${gap}px`, opacity: 0, transform: 'translateY(24px)' }],
            { duration: 220, easing: EASE, fill: 'forwards' });
        a.onfinish = () => { going.current.delete(id); out(); };
    };
    // the room tells everyone, this list included: except about a doodle it had kept back (its sender keeps seeing it), so this
    // list drops it itself once the room has. A refused token is forgotten
    const remove = async id => {
        const res = await fetch(`${api}?id=${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${admin}` } }).catch(() => null);
        if (res?.status === 401) { setAdmin(null); try { localStorage.removeItem('ds-chat-admin'); } catch {} }
        if (!res?.ok) return setNotice(t('chat.error_admin'));
        vanish(id);
    };

    const wipe = () => {
        strokes.current = [];
        origin.current = null;
        paint(canvas.current, []);
        setInked(false);
    };
    // a sent drawing lifts off towards the history above and fades. The sheet is clean at once (the next drawing can
    // start, and the sent one can't go twice); only the picture on screen lifts, then it's redrawn from the clean sheet
    const lift = () => {
        const el = canvas.current;
        strokes.current = [];
        origin.current = null;
        setInked(false);
        if (!el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return paint(el, []);
        const a = el.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-24px)', opacity: 0 }],
            { duration: 220, easing: EASE, fill: 'forwards' });
        a.onfinish = () => {
            if (canvas.current) paint(canvas.current, strokes.current);
            a.cancel();
        };
    };
    // the latest message onto the sheet, to answer on it: it comes down from the history, the lift the other way round
    const copy = () => {
        const last = messages.at(-1), el = canvas.current;
        if (!last) return;
        strokes.current = [...(last.doodle ?? [])];
        origin.current = null;
        paint(el, strokes.current);
        setInked(!!last.doodle);
        setText(last.text);
        if (el.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches)
            el.animate([{ transform: 'translateY(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: EASE });
    };

    // the room took the post: the sheet is cleared and lifts, Send rests for the room's gap
    const sent = () => {
        const was = pending.current.text;
        pending.current = null;
        setBusy(false);
        setText(now => (now === was ? '' : now));   // unless you've started the next one
        lift();
        stick.current = true;
        setCool(true);
        setTimeout(() => setCool(false), 3000);
    };

    const [state, send] = useRoom(url, m => {
        if (m.type === 'hello') {
            stick.current = true;
            // the last few doodles drawn again, one after another, the newest (the one in view) first; after a
            // reconnect none: they've been seen
            fresh.current.clear();
            if (!greeted.current) {
                greeted.current = true;
                let delay = 0;
                for (const x of m.messages.filter(x => x.doodle).slice(-3).reverse()) { fresh.current.set(x.id, delay); delay += replayMs(x.doodle) + 400; }
            }
            setMessages(m.messages);
        }
        if (m.type === 'msg') {
            arrived.current = true;
            const { message } = m;
            if (m.ref && m.ref === pending.current?.ref) {
                mine.current.add(message.id);
                sent();
            } else if (!mine.current.has(message.id)) {
                fresh.current.set(message.id, 0);
                setSaid(message.text ? t('chat.said', { nick: message.nick, text: message.text }) : t('chat.doodle_by', { nick: message.nick }));
            }
            // (a doodle of yours comes again once approved: it's already there)
            setMessages(list => (list.some(x => x.id === message.id) ? list : [...list, message].slice(-HISTORY)));
        }
        if (m.type === 'delete') vanish(m.id);
        if (m.type === 'clear') setMessages([]);
        if (m.type === 'error') {
            if (m.ref === pending.current?.ref) { pending.current = null; setBusy(false); }
            setNotice(t(`chat.error_${['rate', 'nick', 'empty', 'rude', 'dupe'].includes(m.code) ? m.code : 'invalid'}`, { s: m.retry }));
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
    // a new message comes up from the screen's bottom edge, pushing the others up: the list is scrolled to its new end,
    // then drawn back down by the message's height and slid up into place. One arriving mid-slide carries on from there
    useLayoutEffect(() => {
        const ol = list.current, pane = ol?.parentElement;
        const slide = arrived.current;
        arrived.current = false;
        if (!pane || !stick.current) return;
        pane.scrollTop = pane.scrollHeight;
        if (!slide || !ol.lastElementChild || !ol.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const now = getComputedStyle(ol).transform;
        const from = (now === 'none' ? 0 : new DOMMatrix(now).m42) + ol.lastElementChild.offsetHeight + parseFloat(getComputedStyle(ol).rowGap);
        for (const a of ol.getAnimations()) a.cancel();
        ol.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' });   // --ease-in-out: the whole list moves
    }, [messages, top]);

    // drawing: a press starts a stroke (the tool, its nib, ink or rainbow, when it started after the doodle's first), each move
    // adds a point and draws the new piece straight onto the sheet (`trace` keeps the rainbow's hue going), the release
    // records how long it took; the pen stops when the sheet holds MAX_POINTS.
    // offsetX/Y are in the canvas' own box (through the console's 3D transform) but in zoomed pixels, while offsetWidth
    // isn't: Handheld zooms the screen, so the size is scaled by the zoom of the canvas and its ancestors
    useEffect(() => {
        const el = canvas.current, ctx = el.getContext('2d');
        let box = [W, H], cur = null, pts = [], k = 0, began = 0;   // the stroke in progress, its points, where its hue is, when it began
        const at = e => [Math.min(W - 1, Math.max(0, Math.floor((e.offsetX * W) / box[0]))), Math.min(H - 1, Math.max(0, Math.floor((e.offsetY * H) / box[1])))];
        const add = e => {
            const [x, y] = at(e), last = pts.at(-1);
            if (last && last[0] === x && last[1] === y) return;
            if (strokes.current.reduce((n, s) => n + s.p.length / 3, 0) >= MAX_POINTS) return;
            pts.push([x, y]);
            cur.p = encodePoints(pts);
            const img = ctx.getImageData(0, 0, W, H);
            k = trace(cur, plotter(img, 0), pts.length - 1, pts.length, k);
            ctx.putImageData(img, 0, 0);
        };
        const down = e => {
            if (e.button !== 0) return;
            e.preventDefault();
            el.setPointerCapture(e.pointerId);
            let zoom = 1;
            for (let node = el; node; node = node.parentElement) zoom *= parseFloat(getComputedStyle(node).zoom) || 1;
            box = [el.offsetWidth * zoom, el.offsetHeight * zoom];
            // the doodle's clock starts with its first stroke (copied strokes count: a new one comes after their end)
            began = performance.now();
            if (!strokes.current.length || origin.current === null) origin.current = began - Math.max(0, ...strokes.current.map(s => (s.a ?? 0) + (s.m ?? 0)));
            cur = { t: tool === 'pen' ? 'p' : 'e', s: SIZES[tool][size], c: tool === 'pen' && rainbow ? 'r' : 'i', p: '', a: Math.min(MAX_MS, Math.round(began - origin.current)), m: 0 };
            pts = [];
            k = 0;
            strokes.current.push(cur);
            add(e);
        };
        const move = e => { if (cur) add(e); };
        const up = () => {
            if (!cur) return;
            if (!pts.length) strokes.current.pop();
            cur.m = Math.min(MAX_MS, Math.round(performance.now() - began));
            cur = null;
            setInked(bitmap(strokes.current).some(Boolean));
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
    }, [tool, size, rainbow]);

    const ready = state === 'open' && !busy && !cool && nick.length >= NICK_MIN && (text.trim() || inked);
    const submit = e => {
        e.preventDefault();
        if (!ready) return;
        pending.current = { ref: Date.now().toString(36), text };
        setBusy(true);
        send({ type: 'post', ref: pending.current.ref, nick, text, doodle: inked ? strokes.current.filter(s => s.p) : null });
    };

    const shown = notice ?? (state === 'open' ? null : t(`chat.${state}`));
    if (shown) lastShown.current = shown;
    const pressed = 'aria-pressed:border-[var(--ds-ink)] aria-pressed:text-[var(--ds-ink)] aria-pressed:shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)] aria-pressed:[background:linear-gradient(#d3d6da,#fff)]';
    const toggle = (label, on, onClick, icon, extra = '') => (
        <button type="button" aria-pressed={on} aria-label={label} title={label} onClick={onClick} className={`ds-btn h-[26px] w-6 px-0 ${pressed} ${extra}`}>{icon}</button>
    );
    const action = (label, onClick, icon, className = 'h-[26px]', type = 'button', disabled = false) => (
        <button type={type} onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`ds-btn w-6 px-0 disabled:opacity-50 ${className}`}>{icon}</button>
    );
    const dot = px => <span aria-hidden="true" className="block rounded-full bg-current" style={{ width: px, height: px }} />;

    const history = (
        <ScrollPane>
            <ol ref={list} aria-label={t('chat.history')} className="flex min-h-full flex-col justify-end gap-1.5 p-1.5">
                {messages.length === 0 && <li className="m-auto px-2 text-center text-[12px] font-bold text-muted">{state === 'open' ? t('chat.empty') : t(`chat.${state}`)}</li>}
                {messages.map(m => {
                    const h = hue(m.nick);
                    return (
                        <li key={m.id} data-id={m.id} className={`ds-ruled overflow-hidden rounded-[4px] border [--rule:18px] ${mine.current.has(m.id) ? 'border-[var(--ds-accent)]' : 'border-[#9ea3aa]'}`}>
                            <p className="min-h-[18px] text-[12px] font-semibold leading-[18px] [overflow-wrap:anywhere]">
                                <span className="float-left mr-1.5 flex h-[17px] items-center gap-1 rounded-br-[6px] border-b border-r px-1" style={{ background: `hsl(${h} 70% 94%)`, borderColor: `hsl(${h} 35% 70%)` }}>
                                    <From cc={m.cc} lang={lang} t={t} />
                                    <span className="pixel text-[12px] leading-none" style={{ color: `hsl(${h} 60% 30%)` }}>{m.nick}</span>
                                </span>
                                {admin && <button type="button" onClick={() => remove(m.id)} aria-label={t('chat.remove')} title={t('chat.remove')} className="float-right flex h-[18px] w-[18px] items-center justify-center text-[#b3261e] hover:bg-[#fde8e6]"><FiTrash2 size={11} strokeWidth={2.5} aria-hidden="true" /></button>}
                                <time dateTime={new Date(m.ts).toISOString()} className="num float-right px-1 text-[10px] font-bold text-muted">{clock(m.ts)}</time>
                                {m.text}
                            </p>
                            {m.doodle && <Doodle strokes={m.doodle} live={fresh.current.has(m.id)} delay={fresh.current.get(m.id)} alt={t('chat.doodle_by', { nick: m.nick })} />}
                        </li>
                    );
                })}
            </ol>
        </ScrollPane>
    );

    return (
        <>
            {top && createPortal(history, top)}
            <p aria-live="polite" className="visually-hidden">{said}</p>

            <form onSubmit={submit} className="flex min-h-0 flex-1 items-center justify-center gap-[3px] px-1">
                <div role="group" aria-label={t('chat.tools')} className="flex h-[194px] flex-col gap-1">
                    {/* the pen, pressed again, turns rainbow (and back) */}
                    {toggle(t(rainbow ? 'chat.rainbow' : 'chat.pen'), tool === 'pen', () => (tool === 'pen' ? setRainbow(r => !r) : setTool('pen')), <LuPencil size={13} strokeWidth={2.5} aria-hidden="true" />,
                        rainbow ? 'aria-pressed:text-white aria-pressed:[background:linear-gradient(135deg,#ff5f5f,#ffb52e,#8ed04a,#3ec6ff,#b48cff)]' : '')}
                    {toggle(t('chat.eraser'), tool === 'eraser', () => setTool('eraser'), <LuEraser size={13} strokeWidth={2.5} aria-hidden="true" />)}
                    <span aria-hidden="true" className="mx-1 my-0.5 border-t border-[#c9cdd2]" />
                    {toggle(t('chat.thick'), size === 'thick', () => setSize('thick'), dot(8))}
                    {toggle(t('chat.thin'), size === 'thin', () => setSize('thin'), dot(4))}
                </div>

                <div className="ds-ruled relative h-[194px] w-[258px] shrink-0 overflow-hidden rounded-[4px] border border-[#9ea3aa] [--rule:24px]">
                    <canvas ref={canvas} width={W} height={H} role="img" aria-label={t('chat.canvas')}
                        className="absolute inset-0 h-[192px] w-[256px] cursor-crosshair touch-none [image-rendering:pixelated]" />
                    <input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_TEXT} placeholder={t('chat.placeholder')}
                        aria-label={t('chat.message')} enterKeyHint="send" autoComplete="off"
                        className="absolute inset-x-0 top-0 h-[24px] appearance-none rounded-none border-b border-[#9ea3aa] px-2 text-[13px] font-semibold [background-color:color-mix(in_srgb,var(--ds-accent)_8%,#fff)] placeholder:text-[#6f757d] focus:border-[var(--ds-accent)] focus:shadow-[inset_0_-1px_0_var(--ds-accent)] focus:outline-none" />
                    <p role="status" className="pointer-events-none absolute inset-x-1 bottom-1.5 text-center">
                        <span className={`${shown ? 'settle' : 'leave'} inline-block rounded-[3px] border border-[#9ea3aa] bg-white/90 px-1.5 text-[11px] font-bold leading-5 text-[#3a4048]`}>{shown || lastShown.current}</span>
                    </p>
                </div>

                <div className="flex h-[194px] flex-col gap-1">
                    {/* Send is the one filled button once there's something to send */}
                    {action(t('chat.send'), undefined, <FiSend size={14} strokeWidth={2.5} aria-hidden="true" />,
                        `h-[60px] ${ready ? 'border-[var(--ds-ink)] text-white [background:var(--ds-ink)] shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_0_rgb(0_0_0/0.15)]' : ''}`, 'submit', !ready)}
                    {action(t('chat.copy'), copy, <FiCopy size={12} strokeWidth={2.5} aria-hidden="true" />, 'h-[26px]', 'button', !messages.length)}
                    {review && <a href={review} target="_blank" rel="noreferrer" aria-label={t('chat.review')} title={t('chat.review')} className="ds-btn h-[26px] w-6 px-0 text-[#b3261e]"><FiInbox size={12} strokeWidth={2.5} aria-hidden="true" /></a>}
                    {action(t('chat.clear'), () => { wipe(); setText(''); }, <FiTrash2 size={12} strokeWidth={2.5} aria-hidden="true" />, 'mt-auto h-[26px]', 'button', !inked && !text)}
                </div>
            </form>
        </>
    );
}
