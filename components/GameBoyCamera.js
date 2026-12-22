import { useCallback, useEffect, useRef, useState } from 'react';
import { FiDownload, FiTrash2 } from 'react-icons/fi';
import Bits, { GLYPHS } from './Bits';
import { blip } from './blip';
import { PHOTO, develop, mirror } from './gbPhoto';

// The Game Boy's camera, on its LCD while its cartridge is in: what the visitor's own camera sees in
// four shades (gbPhoto.js); A takes the photo, which the page prints (Print, below). The camera is asked for once the
// cartridge is in and this shows (`on`), and let go (its light off) as soon as this can't be seen (`on`), the tab is hidden or it's gone.
// The frames never leave the browser
const FPS = 15;
// getUserMedia's refusals, by name (`gb.camera.<key>`)
const ERRORS = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'none', OverconstrainedError: 'none' };

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const paint = (canvas, shades, colors) => {
    const g = canvas.getContext('2d'), out = g.createImageData(PHOTO.w, PHOTO.h), inks = colors.slice(0, 4).map(hex => [...rgb(hex), 255]);
    shades.forEach((v, i) => out.data.set(inks[v], i * 4));
    g.putImageData(out, 0, 0);
};

// `onAct`: what A does now (the bottom bar says it); `printing`: the last photo is on its way out, the picture stays still
export default function GameBoyCamera({ t, icon, colors, on, level, printing, onPrint, onAct }) {
    const [phase, setPhase] = useState('asking');   // asking, live, or an error's key
    const video = useRef(null), lcd = useRef(null);
    const stream = useRef(null), turn = useRef(0);   // `turn`: a grant that comes after its turn is let go at once
    const shades = useRef(null);

    const stop = useCallback(() => {
        turn.current++;
        stream.current?.getTracks().forEach(track => track.stop());
        stream.current = shades.current = null;
        if (video.current) video.current.srcObject = null;
        setPhase('asking');
    }, []);
    const start = useRef();
    // it turns on by itself: the cartridge seated and the screen lit, or the tab seen again
    useEffect(() => {
        if (!on) return;
        const seen = () => (document.hidden ? stop() : start.current());
        start.current();
        document.addEventListener('visibilitychange', seen);
        window.addEventListener('pagehide', stop);
        return () => {
            document.removeEventListener('visibilitychange', seen);
            window.removeEventListener('pagehide', stop);
            stop();
        };
    }, [on, stop]);

    start.current = async () => {
        if (document.hidden) return;
        if (!navigator.mediaDevices?.getUserMedia) return setPhase('insecure');
        const mine = ++turn.current;
        setPhase('asking');
        try {
            const got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
            if (mine !== turn.current) return got.getTracks().forEach(track => track.stop());
            stream.current = got;
            // unplugged, or the permission taken back
            got.getVideoTracks()[0].onended = () => { if (stream.current === got) { stop(); setPhase('busy'); } };
            video.current.srcObject = got;
            await video.current.play();
            if (mine === turn.current) setPhase('live');
        } catch (e) {
            if (mine !== turn.current) return;
            stop();
            setPhase(ERRORS[e.name] ?? 'busy');
        }
    };

    // the viewfinder: the middle of the picture at the sensor's size, mirrored
    useEffect(() => {
        if (phase !== 'live' || printing) return;
        const { w, h } = PHOTO, small = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const g = small.getContext('2d', { willReadFrequently: true }), exposure = {};
        g.setTransform(-1, 0, 0, 1, w, 0);
        g.imageSmoothingQuality = 'medium';
        const draw = () => {
            const v = video.current;
            if (!v || v.readyState < 2 || !lcd.current) return;
            const k = Math.max(w / v.videoWidth, h / v.videoHeight), vw = v.videoWidth * k, vh = v.videoHeight * k;
            g.drawImage(v, (w - vw) / 2, (h - vh) / 2, vw, vh);
            shades.current = develop(g.getImageData(0, 0, w, h).data, w, h, exposure);
            paint(lcd.current, shades.current, colors);
        };
        draw();
        const id = setInterval(draw, 1000 / FPS);
        return () => clearInterval(id);
    }, [phase, printing, colors]);

    const shoot = () => {
        if (printing || !shades.current) return;
        blip('shutter', level);
        onPrint({ shades: mirror(shades.current, PHOTO.w), at: new Date() });
    };

    const live = phase === 'live';
    const act = live ? (printing ? null : 'shoot') : phase === 'asking' ? null : 'retry';
    useEffect(() => { onAct(act); }, [act, onAct]);

    return (
        <>
            {/* (in the page, or iOS doesn't play it) */}
            <video ref={video} muted playsInline aria-hidden="true" className="pointer-events-none absolute h-px w-px opacity-0" />
            {live ? (
                <button type="button" onClick={shoot} aria-disabled={!!printing} aria-label={t('gb.camera.shoot')} className="gb-item gb-finder">
                    <canvas ref={lcd} width={PHOTO.w} height={PHOTO.h} aria-hidden="true" className="block h-[112px] w-[128px] [image-rendering:pixelated]" />
                    {printing && <span aria-hidden="true" className="gb-shutter" />}
                    {printing && <span className="gb-label gb-printing">{t('gb.camera.printing')}</span>}
                </button>
            ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[4px] px-1.5 text-center">
                    <Bits rows={icon} scale={2} className={phase === 'asking' ? 'gb-hop' : ''} />
                    <p role="status">{t(`gb.camera.${phase}`)}</p>
                    {phase === 'asking' && <p className="gb-dim">{t('gb.camera.private')}</p>}
                    {act && <button type="button" onClick={() => { blip('select', level); start.current(); }} className="gb-item gb-btn">{t(`gb.camera.${act}`)}<Bits rows={GLYPHS.next} /></button>}
                </div>
            )}
        </>
    );
}

// The print: an instant photo in dots, the camera's four shades in a printer's greys on white card, the date in the wide edge
// under it
const EDGE = 12, PAPER = { w: PHOTO.w + EDGE * 2, h: PHOTO.h + EDGE + 40 }, DOT = 4;   // (saved at DOT times its size)
const INKS = ['#2b292c', '#757278', '#b7b4b4', '#e6e2da'], CARD = '#faf8f3';
function sheet(shades, at) {
    const { w, h } = PAPER;
    const small = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = small.getContext('2d', { willReadFrequently: true });
    const pad = n => `${n}`.padStart(2, '0');
    const day = [pad(at.getDate()), pad(at.getMonth() + 1), at.getFullYear()], time = [pad(at.getHours()), pad(at.getMinutes())];
    // the words in the pixel font, their dots all or nothing
    g.font = `500 11px ${getComputedStyle(document.documentElement).getPropertyValue('--font-pixel').trim() || 'monospace'}`;
    const middle = (text, y) => g.fillText(text, Math.round((w - g.measureText(text).width) / 2), y);
    middle(`${day.join('/')}  ${time.join(':')}`, h - 22);
    middle('alessiogiacobbe.dev', h - 9);
    const words = g.getImageData(0, 0, w, h).data;
    const dot = (ink, x, y, a = 1, b = 1) => { g.fillStyle = ink; g.fillRect(x, y, a, b); };
    dot(CARD, 0, 0, w, h);
    for (let i = 0; i < w * h; i++) if (words[i * 4 + 3] > 110) dot(INKS[1], i % w, Math.floor(i / w));
    shades.forEach((v, i) => dot(INKS[v], EDGE + (i % PHOTO.w), EDGE + Math.floor(i / PHOTO.w)));
    const big = Object.assign(document.createElement('canvas'), { width: w * DOT, height: h * DOT }), b = big.getContext('2d');
    b.imageSmoothingEnabled = false;
    b.drawImage(small, 0, 0, big.width, big.height);
    return { src: big.toDataURL('image/png'), name: `camera-${[...day].reverse().join('-')}-${time.join('')}${pad(at.getSeconds())}.png` };
}

const within = (x, a, b) => Math.max(a, Math.min(b, x));
let front = 0;   // the last one touched lies over the others

// it feeds out of the printer a few lines at a time, buzzing; then it's a photo to hang anywhere on the page, over the scene:
// dragged (or moved with the arrows), it hangs where it's let go from a pin, swinging a little. Pointed at, touched or
// focused, its bottom edge has its two buttons, save and delete. It outlives the camera, for the visit. `onDone` once it's out.
// With the scene (`onHang`), once out it goes on the wall there (wall.js), and only its buttons stay here, for the keyboard
export function Print({ t, photo, level, onDone, onDismiss, onHang }) {
    const [{ src, name }] = useState(() => sheet(photo.shades, photo.at));
    const [still] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
    const [fed, setFed] = useState(() => (still ? PAPER.h : 0));
    // where: a share of the room the window leaves it, so it stays in view at any size
    const [spot, setSpot] = useState(() => ({ x: innerWidth >= 768 ? 0.94 : 0.5, y: innerWidth >= 768 ? 0.8 : 0.72 }));
    const [tilt, setTilt] = useState(0);
    const [z, setZ] = useState(() => ++front);
    const [pinned, setPinned] = useState(0);   // how many times it's been hung (0: just printed)
    const [held, setHeld] = useState(false);
    const drag = useRef(null), el = useRef(null);
    const done = fed >= PAPER.h;
    const buzz = useRef(), hung = useRef(null), saver = useRef(null);
    const [onWall, setHung] = useState(false);
    buzz.current = level;
    const askew = () => setTilt((Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 5));
    useEffect(() => {
        if (done && onHang) {
            const { left: x, top: y, width: w } = el.current.getBoundingClientRect();
            onHang(hung.current = { src, name, rect: { x, y, w }, up: () => setHung(true), save: () => saver.current.click(), gone: onDismiss });
            return onDone();
        }
        if (done) { askew(); return onDone(); }
        const id = setInterval(() => { blip('print', buzz.current); setFed(n => Math.min(PAPER.h, n + 4)); }, 75);
        return () => clearInterval(id);
    }, [done, onDone]);   // eslint-disable-line react-hooks/exhaustive-deps
    // a whole number of the device's pixels to a dot, so they're all the same size
    const [width] = useState(() => {
        const target = innerWidth >= 768 ? Math.min(270, innerWidth * 0.19) : 170;
        return (PAPER.w * Math.max(1, Math.round((target * devicePixelRatio) / PAPER.w))) / devicePixelRatio;
    });
    const height = (width * PAPER.h) / PAPER.w;
    const moveTo = (x, y) => setSpot({ x: within(x / (innerWidth - width), 0, 1), y: within(y / (innerHeight - height), 0, 1) });
    // thrown away, it comes off its pin and drops (reduced motion: it fades)
    const leaving = useRef(false);
    const toss = () => {
        if (leaving.current) return;
        leaving.current = true;
        el.current.inert = true;
        const to = still ? { opacity: 0 } : { opacity: 0, transform: `translateY(40vh) rotate(${tilt < 0 ? -16 : 16}deg)` };
        el.current.animate(to, { duration: still ? 150 : 280, easing: still ? 'ease' : 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' }).finished.then(onDismiss, () => {});
    };
    const hang = () => { askew(); setPinned(n => n + 1); };

    const down = e => {
        if (!done || e.button || e.target.closest('a, button')) return;
        el.current.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX - spot.x * (innerWidth - width), y: e.clientY - spot.y * (innerHeight - height), fromX: e.clientX, fromY: e.clientY, lastX: e.clientX };
        setZ(++front);
    };
    const move = e => {
        e.stopPropagation();   // (the scene under it doesn't follow the pointer meanwhile)
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        if (!held && Math.hypot(e.clientX - d.fromX, e.clientY - d.fromY) < 4) return;   // a tap: only its buttons
        setHeld(true);
        moveTo(e.clientX - d.x, e.clientY - d.y);
        // it trails after the hand
        if (!still) setTilt(a => a * 0.8 + within((d.lastX - e.clientX) * 0.9, -14, 14) * 0.2);
        d.lastX = e.clientX;
    };
    const up = e => {
        if (drag.current?.id !== e.pointerId) return;
        drag.current = null;
        // (the keyboard goes back to the console; tapped with a finger, it keeps its buttons up)
        if (held || e.pointerType === 'mouse') el.current.blur();
        if (held) { setHeld(false); hang(); }
    };
    // its keys are its own (Enter on the page is the console's A): the arrows move it, Delete throws it away
    const keys = e => {
        if (e.key === 'Tab') return;
        e.stopPropagation();
        const by = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
        if (by && done) {
            e.preventDefault();
            moveTo(spot.x * (innerWidth - width) + by[0], spot.y * (innerHeight - height) + by[1]);
            if (!pinned) hang();
        }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); toss(); }
    };
    const keysOf = tossed => <>
        <a ref={saver} href={src} download={name}><FiDownload size={13} strokeWidth={2.75} aria-hidden="true" />{t('gb.camera.save')}</a>
        <button type="button" onClick={tossed}><FiTrash2 size={13} strokeWidth={2.75} aria-hidden="true" />{t('gb.camera.dismiss')}</button>
    </>;
    // (focused, the one on the wall shows its buttons: `lit`)
    if (onWall) return (
        <div role="group" aria-label={t('gb.camera.photo')} className="visually-hidden" onKeyDown={e => e.key !== 'Tab' && e.stopPropagation()}
            onFocusCapture={() => { hung.current.lit = true; }} onBlurCapture={() => { hung.current.lit = false; }}>
            {keysOf(() => { hung.current.toss = true; })}
        </div>
    );
    return (
        <div ref={el} role="group" aria-label={t('gb.camera.photo')} tabIndex={done ? 0 : -1} className={`gb-photo ${done ? 'is-done' : ''} ${held ? 'is-held' : ''}`}
            style={{ width, zIndex: z, left: `calc(${spot.x} * (100% - ${width}px))`, top: `calc(${spot.y} * (100% - ${height}px))`, '--tilt': `${tilt}deg` }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
            {/* (keyed: each time it's hung, it swings) */}
            <div key={pinned} className={`gb-card ${pinned && !held ? 'is-hung' : ''}`} style={{ aspectRatio: `${PAPER.w} / ${PAPER.h}` }}>
                <img src={src} alt="" draggable={false} style={{ transform: `translateY(${(1 - fed / PAPER.h) * 100}%)` }} />
                {done && (
                    <div className="gb-card-keys">
                        {keysOf(toss)}
                    </div>
                )}
                {!!pinned && <span aria-hidden="true" className="gb-pin" />}
            </div>
            <div className="gb-printer" aria-hidden="true" />
            <p role="status" className="visually-hidden">{t(done ? 'gb.camera.printed' : 'gb.camera.printing')}</p>
        </div>
    );
}
