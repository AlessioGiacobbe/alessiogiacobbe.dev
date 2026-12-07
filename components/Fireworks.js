import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FiChevronLeft } from 'react-icons/fi';
import useTranslation from '../i18n';
import * as glide from './glide';
import { canvasTexture, studio } from './Handheld';
import { DNA, createSky } from './pyro';

// /fireworks: an endless grid of firework packs lying on a cream table, tilted, each row half a step along from the last.
// As on a watch's app grid, the packs are full size in the middle of the window and get smaller, and drawn in, towards
// its edges, where they fade out; the ones coming in fade in the same way, so the grid has no end. They float; while the
// grid moves they trail behind where it's held, the further off the more (grass in the wind), and settle when it stops;
// they turn their sides out towards the edges. Drag, swipe, the wheel (two fingers) or the arrows move it; Esc or the
// chip goes back.
// A tap on a pack (or Enter: the one in the middle) picks it up: it comes to you turning round, over the table (blurred),
// and it can join the three bottom right, a fanned row (the same one more than once too; a fourth pushes the first out; a
// tap on the row takes the last one off). With three there, they can be lit (the button over the row's foot): night falls
// and their fireworks (their DNA: pyro.js) go up together, over each other; the bursts light the table and the packs. A
// tap in the sky meanwhile bursts one more there. Its own type: Nunito at its heaviest, not the console's pixels.
// `open` brings it in (glide.js): the console goes up out of the window and the packs come up from below as the cream
// fades in, and back (loaded at /fireworks, they rise in over the page's cream). onShown(true) once it's all here (the
// console can rest), onShown(false) as it starts to go.
export const COVERS = ['air-travel', 'atomic', 'beast-crackers', 'big-apple-bomb', 'black-bat', 'cherry', 'double-voice', 'eagle-rocket', 'hot-giraffe',
    'kwong-man-loong', 'mad-dog', 'magical-shots', 'phoenix-rocket', 'poha', 'super-charged', 'super-flash', 'thunder-bomb', 'wong-kwong-hing'];
const url = name => `/covers/${name}.webp`;   // made by scripts/covers.mjs
// a pack's name, as printed on it
const nameOf = cover => COVERS[cover].split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');

const TILT = -0.24;                 // the grid's tilt (radians)
const PX = 1.12, PY = 1.56;         // the grid's step along a row and between rows, in packs (a pack's long side is about 1)
const DEPTH = 0.14;                 // a pack's thickness
const CORE = 0.28, SOFT = 0.86;      // the squeeze: full size within CORE of the window's half size, then drawn in towards CORE + SOFT
const FAR = 1.9;                    // where (before the squeeze) a pack has faded out
const FOV = 22;
const TRAIL = 0.035;                // moving, a pack trails behind by its speed times this (seconds) for every 1000 px from where it's held
const LAG = 0.25;                   // and at most this far (in packs)
const RISE = 1.3;                    // how far below its place a pack is before it comes in: the window's height times this
const STAGGER = 0.08;               // (the bottom rows a little behind the top ones; Handheld's camera goes as far)
const BLUR = 5;                     // the table's blur (px), while a pack is picked up or the sky is lit
const NIGHT = [0.06, 0.07, 0.14];   // the light left on the table at night (it multiplies the scene)
const PIXELS = 5e6;                 // device pixels per canvas at most (a big window at 2x would be 12 million, twice over)

const clamp = x => Math.max(0, Math.min(1, x));
const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);
// which label a cell gets: the same one again is at least four packs away, never next to itself
const coverOf = (a, b) => (((3 * a + 4 * b) % COVERS.length) + COVERS.length) % COVERS.length;
const hash = (a, b) => {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// a pack: a box with the label on its front; its sides take the label's edge, stretched over them (it's wrapped round)
function packGeometry(THREE, w, h) {
    const box = new THREE.BoxGeometry(w, h, DEPTH), uv = box.attributes.uv, e = 0.02;
    for (let i = 0; i < 16; i++) {   // the faces +x, -x, +y, -y, four corners each
        const face = i >> 2;
        if (face < 2) uv.setX(i, face === 0 ? 1 - e + e * uv.getX(i) : e * uv.getX(i));
        else uv.setY(i, face === 2 ? 1 - e + e * uv.getY(i) : e * uv.getY(i));
    }
    return box;
}

export default function Fireworks({ open, onShown, onClose, onFail }) {
    const { t } = useTranslation('index');
    const layer = useRef(null);
    const mount = useRef(null);
    const stage = useRef(null);       // where a pack picked up sits
    const heap = useRef(null);        // where the pile is
    const api = useRef(null);         // what the buttons ask the scene to do
    const wake = useRef(null);
    const cream = useRef(null);       // the table's cream, under the packs: it fades in and out with the move
    const ready = useRef(false);      // the scene can draw (the move waits for it)
    const first = useRef(true);
    const live = useRef({});
    live.current = { open, onShown, onClose };
    const [focus, setFocus] = useState(-1);       // the pack (its cover) picked up
    const [picked, setPicked] = useState([]);     // the pile's covers, bottom up, at most three
    const [showing, setShowing] = useState(false);
    const [settled, setSettled] = useState(false);   // it's all here: its buttons show

    // the move starts once the scene can draw (or from there, once it can; loaded at /fireworks, the packs rise in over the
    // page's cream the same way); going, the console draws again at once
    useLayoutEffect(() => {
        if (first.current && !open) return;   // mounted ahead, to be ready: hidden until it's opened
        const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        first.current = false;
        layer.current.style.visibility = 'visible';
        if (ready.current) glide.go(open, { motion });
        if (!open) { onShown?.(false); setSettled(false); }
        wake.current?.();
    }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const el = mount.current, root = layer.current;
        const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let disposed = false, cleanup = () => {};

        (async () => {
            const THREE = await import('three');
            // two canvases: the table and its packs (blurred when something's in front), and in front of it (with the night
            // between them) the pack picked up, the selection and the sky
            const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            const front = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            const loader = new THREE.TextureLoader();
            const textures = await Promise.all(COVERS.map(name => loader.loadAsync(url(name))));
            if (disposed) { renderer.dispose(); front.dispose(); return; }
            const night = document.createElement('div');
            for (const r of [renderer, front]) r.toneMapping = THREE.NeutralToneMapping;
            for (const node of [renderer.domElement, night, front.domElement]) {
                Object.assign(node.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none' });
                el.appendChild(node);
            }
            // (the night and the front canvas start hidden: a blending layer and a window-sized one, for nothing yet)
            Object.assign(night.style, { right: '0', bottom: '0', mixBlendMode: 'multiply', opacity: '0', visibility: 'hidden' });
            front.domElement.style.visibility = 'hidden';
            // the table's blur is eased in the tick (a CSS transition on a canvas drawn every frame flickers as it ends)
            const table = renderer.domElement.style;
            table.willChange = 'filter';
            let blurred = 0, blurAt = '';
            const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

            // each label's pack, the same area whatever its shape; the wide ones lie turned, long side up like the rest
            const packs = textures.map(texture => {
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.anisotropy = anisotropy;
                const aspect = texture.image.width / texture.image.height, turned = aspect > 1, narrow = turned ? 1 / aspect : aspect;
                const long = Math.min(1.08, Math.sqrt(0.56 / narrow)), short = long * narrow;
                return { texture, turned, w: short, h: long, geometry: turned ? packGeometry(THREE, long, short) : packGeometry(THREE, short, long) };
            });
            // the scale at which a pack fits in w x h (standing upright, the wide ones wide)
            const fit = (cover, w, h) => { const p = packs[cover]; return Math.min(w / (p.turned ? p.h : p.w), h / (p.turned ? p.w : p.h)); };

            // a warm lamp high on the left (the shadows fall down and right) and the room's light, in both scenes
            const lit = (scene, r) => {
                const pmrem = new THREE.PMREMGenerator(r);
                scene.environment = pmrem.fromEquirectangular(studio(THREE)).texture;
                scene.environmentIntensity = 0.6;
                pmrem.dispose();
                const lamp = new THREE.DirectionalLight('#fff3e2', 1.5), room = new THREE.HemisphereLight('#ffffff', '#cdbb9c', 1);
                lamp.position.set(-0.5, 0.8, 1);
                scene.add(lamp, room);
                return { lamp, room };
            };
            const scene = new THREE.Scene(), top = new THREE.Scene();
            lit(scene, renderer);
            const topLights = lit(top, front);
            const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1);
            const sky = createSky(THREE, top, { motion });
            sky.warm(front, camera);

            // a pack's shadow on the table: a blurred rounded rectangle (60% of the texture), stretched to it
            const halo = canvasTexture(THREE, 128, 128, g => {
                g.filter = 'blur(12px)';
                g.fillStyle = 'rgb(92,60,28)';
                g.beginPath();
                g.roundRect(26, 26, 76, 76, 8);
                g.fill();
            });
            const plane = new THREE.PlaneGeometry(1, 1);

            // the packs on screen, by cell; spare ones wait for the next cell that comes in
            const items = new Map(), spare = [];
            const take = (a, b, key) => {
                const item = spare.pop() ?? (() => {
                    const mesh = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ map: halo, roughness: 0.5, transparent: true }));
                    const shadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false }));
                    shadow.renderOrder = -1;
                    scene.add(mesh, shadow);
                    return { mesh, shadow };
                })();
                const cover = coverOf(a, b), pack = (item.pack = packs[cover]);
                item.mesh.geometry = pack.geometry;
                item.mesh.material.map = pack.texture;
                item.mesh.visible = item.shadow.visible = true;
                return Object.assign(item, { key, cover, phase: hash(a, b) * Math.PI * 2, lift: 0, liftV: 0, ox: 0, oxV: 0, oy: 0, oyV: 0, lifted: false, back: 0, landed: 0 });
            };

            // the canvases, and in them the window (all of it but on iOS, where the layer runs under Safari's bars)
            let W = 1, H = 1, unit = 1, layerTop = 0;
            const resize = () => {
                const w = el.clientWidth, h = el.clientHeight, seen = innerHeight;
                layerTop = root.getBoundingClientRect().top;
                W = w;
                H = Math.min(h, seen);
                // a pack's long side: about a third of the window's short side
                unit = Math.max(150, Math.min(270, 0.34 * Math.min(W, H)));
                const ratio = Math.min(2, devicePixelRatio, Math.sqrt(PIXELS / (w * h)));
                for (const r of [renderer, front]) r.setPixelRatio(ratio);
                renderer.setSize(w, h);
                front.setSize(w, h);
                sky.resize(W, H, front.getPixelRatio());
                camera.aspect = w / h;
                // one unit is one CSS pixel at the table; the window's middle is the world's origin
                const dist = h / 2 / Math.tan((FOV * Math.PI) / 360);
                camera.position.set(0, -layerTop + seen / 2 - h / 2, dist);
                camera.near = dist / 10;
                camera.far = dist * 3;
                camera.updateProjectionMatrix();
            };
            const observer = new ResizeObserver(resize);
            observer.observe(el);
            addEventListener('scroll', resize);   // iOS: the page is held scrolled (Handheld), which moves the window down the layer
            resize();

            // where the grid is (px, y up) and how fast it's going
            const pan = { x: 0, y: 0 }, vel = { x: 0, y: 0 };
            // how fast it's actually moving (whatever moves it, smoothed), and where it's held (or was last)
            const flow = { x: 0, y: 0 }, was = { x: 0, y: 0 };
            // the wheel's distance still to go: covered over the next few frames, so a mouse's notches glide
            const pend = { x: 0, y: 0 };
            let wind = [0, 0];
            let drag = null, pointer = null;
            const cos = Math.cos(TILT), sin = Math.sin(TILT);
            // the pack at a point (world px), as last drawn
            const under = (x, y) => {
                for (const item of items.values()) {
                    if (item.alpha < 0.3 || item.lifted) continue;
                    const dx = x - item.x, dy = y - item.y, lx = dx * cos + dy * sin, ly = dy * cos - dx * sin;
                    if (Math.abs(lx) < (item.pack.w / 2) * item.px && Math.abs(ly) < (item.pack.h / 2) * item.px) return { item, lx, ly };
                }
                return null;
            };
            const world = (cx, cy) => [cx - W / 2, innerHeight / 2 - cy];
            const middle = rect => world(rect.left + rect.width / 2, rect.top + rect.height / 2);

            // in front: the pack picked up (it comes off the table, and goes back to it, or into the row), the row, the ones
            // leaving it (taken off, or lit: they fly up). A pose: where, turned how, how big. `shells`: the DNA being shown
            let clock = 0, held = null, showing = false, dark = 0, inked = false, tapped = 0, shells = [];
            const pile = [], gone = [];
            const solid = cover => {
                const mesh = new THREE.Mesh(packs[cover].geometry, new THREE.MeshStandardMaterial({ map: packs[cover].texture, roughness: 0.5, transparent: true }));
                top.add(mesh);
                return mesh;
            };
            const drop = mesh => { mesh.removeFromParent(); mesh.material.dispose(); };
            const poseOf = m => ({ x: m.position.x, y: m.position.y, z: m.position.z, rx: m.rotation.x, ry: m.rotation.y, rz: m.rotation.z, s: m.scale.x, spin: 0 });
            const toward = (pose, goal, k) => { for (const key in goal) pose[key] += (goal[key] - pose[key]) * k; };
            const place = (mesh, p) => {
                mesh.position.set(p.x, p.y, p.z);
                mesh.rotation.set(p.rx, p.ry + p.spin, p.rz);
                mesh.scale.setScalar(p.s);
            };
            const report = () => setPicked(pile.map(entry => entry.cover));

            const pickUp = item => {
                if (held || showing) return;
                held = { item, key: item.key, cover: item.cover, mesh: solid(item.cover), pose: poseOf(item.mesh), back: false };
                held.pose.spin = motion ? -Math.PI * 2 : 0;   // it turns round once on its way
                item.lifted = true;
                setFocus(item.cover);
            };
            // back to its place, straight (no turning: a pack turning round on its way down flutters)
            const putBack = () => {
                if (!held || held.back) return;
                held.back = true;
                setFocus(-1);
            };
            const add = () => {
                if (!held || held.back) return;
                if (pile.length >= 3) remove(0);
                const shadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: halo, transparent: true, opacity: 0, depthWrite: false }));
                top.add(shadow);
                pile.push({ cover: held.cover, mesh: held.mesh, shadow, pose: { ...held.pose, spin: 0 } });
                // the table gets its pack back (one like it is on the pile now)
                Object.assign(held.item, { lifted: false, back: clock });
                held = null;
                setFocus(-1);
                report();
            };
            // one leaves the row (the last, unless it's said which)
            const remove = (i = pile.length - 1) => {
                const [entry] = pile.splice(i, 1);
                if (!entry) return;
                gone.push({ cover: entry.cover, mesh: entry.mesh, shadow: entry.shadow, pose: entry.pose, at: clock });
                report();
            };
            const finish = () => {
                showing = false;
                setShowing(false);
            };
            const launch = () => {
                if (pile.length < 3 || showing) return;
                putBack();
                showing = true;
                setShowing(true);
                shells = pile.map(entry => DNA[COVERS[entry.cover]]);
                // lit, they're spent: off they fly, one after the other, and the row is empty again
                pile.splice(0).forEach((entry, i) => gone.push({ cover: entry.cover, mesh: entry.mesh, shadow: entry.shadow, pose: entry.pose, at: clock + i * 0.08, up: true }));
                report();
                // (the last shells are still falling when it's over: they go out, quickly, and the light comes back)
                sky.play(shells, { onEnd: () => { sky.stop(); finish(); } });
            };
            const stop = () => {
                if (!showing) return;
                sky.stop();
                finish();
            };
            api.current = { add, remove, launch };

            const onDown = e => {
                if (e.button > 0) return;
                // lit: a tap sends one of the three up to burst there (not too often); a pack picked up: a tap anywhere puts it back
                if (showing) {
                    if (clock - tapped > 0.2) {
                        tapped = clock;
                        sky.shoot(...world(e.clientX, e.clientY), shells[Math.floor(Math.random() * shells.length)]);
                    }
                    return;
                }
                if (held) return putBack();
                el.setPointerCapture(e.pointerId);
                drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, t: performance.now(), moved: 0 };
                vel.x = vel.y = 0;
                pend.x = pend.y = 0;
                wind = world(e.clientX, e.clientY);
                el.style.cursor = 'grabbing';
            };
            const onMove = e => {
                if (e.pointerType !== 'touch') pointer = world(e.clientX, e.clientY);
                if (!drag || e.pointerId !== drag.id) return;
                const t = performance.now(), dx = e.clientX - drag.lastX, dy = e.clientY - drag.lastY, gap = Math.max(8, t - drag.t) / 1000;
                pan.x += dx;
                pan.y -= dy;
                wind = world(e.clientX, e.clientY);
                vel.x += (dx / gap - vel.x) * 0.4;
                vel.y += (-dy / gap - vel.y) * 0.4;
                drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
                Object.assign(drag, { lastX: e.clientX, lastY: e.clientY, t });
            };
            const onUp = e => {
                if (!drag || e.pointerId !== drag.id) return;
                // a tap picks up the pack under it; a drag lets go with its speed (none if held still)
                if (drag.moved < 6) {
                    const hit = under(...world(e.clientX, e.clientY));
                    if (hit) pickUp(hit.item);
                }
                if (performance.now() - drag.t > 80) vel.x = vel.y = 0;
                drag = null;
                el.style.cursor = '';
            };
            const onLeave = () => { pointer = null; };
            const onWheel = e => {
                e.preventDefault();
                if (held || showing) return;
                const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? H : 1;
                pend.x -= e.deltaX * k;
                pend.y += e.deltaY * k;
                vel.x = vel.y = 0;
                wind = world(e.clientX, e.clientY);
            };
            const onKey = e => {
                if (!live.current.open) return;
                // Esc: the sky goes out, or the pack goes back, or the page does
                if (e.key === 'Escape') return showing ? stop() : held ? putBack() : live.current.onClose?.();
                if (held || showing) return;
                // Enter picks up the pack nearest the middle (a button with the focus keeps its Enter)
                if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest?.('button')) {
                    e.preventDefault();
                    let best = null;
                    for (const item of items.values()) if (item.alpha > 0.9 && (!best || Math.hypot(item.x, item.y) < Math.hypot(best.x, best.y))) best = item;
                    return best && pickUp(best);
                }
                const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                if (!step) return;
                e.preventDefault();
                wind = [0, 0];
                if (step[0]) vel.x = step[0] * 1100;
                if (step[1]) vel.y = step[1] * 1100;
            };
            el.addEventListener('pointerdown', onDown);
            el.addEventListener('pointermove', onMove);
            el.addEventListener('pointerup', onUp);
            el.addEventListener('pointercancel', onUp);
            el.addEventListener('pointerleave', onLeave);
            el.addEventListener('wheel', onWheel, { passive: false });
            window.addEventListener('keydown', onKey);
            // at rest (nothing pressed, moved or turned for 3 s, nothing on its way) it draws 30 frames a second, as Handheld
            let stirred = performance.now();
            const stir = () => { stirred = performance.now(); };
            for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(type, stir, { passive: true });

            let raf = 0, running = false, last = 0, shown = null, arrived = false, creamAt = -1;
            const spring = (x, v, goal, k, c, dt) => { v += ((goal - x) * k - v * c) * dt; return [x + v * dt, v]; };
            const tick = now => {
                raf = requestAnimationFrame(tick);
                // about 60 frames a second at most (every other refresh at 120 Hz), 30 at rest, as Handheld
                const m = glide.at(now), still = now - stirred > 3000 && !held && !showing && !gone.length && !drag
                    && Math.abs(vel.x) + Math.abs(vel.y) < 5 && Math.abs(pend.x) + Math.abs(pend.y) < 1 && (m === 0 || m === 1)
                    && (dark === 0 || dark === 1) && (blurred === 0 || blurred === 1);
                if (now - last < (still ? 28 : 10)) return;
                const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)), time = (clock = now / 1000);
                last = now;
                const { open } = live.current;
                if (open !== shown) {
                    shown = open;
                    arrived = false;
                    // going: the sky goes out and the pack picked up goes back to the table (the row stays)
                    if (!open) {
                        stop();
                        putBack();
                    }
                }
                // where the pack picked up and the pile go (read before anything is written to the page)
                const room = held && !held.back ? stage.current.getBoundingClientRect() : null;
                const spot = pile.length ? heap.current.getBoundingClientRect() : null;
                // the move: the packs come up (or go down). The console's backdrop turns cream meanwhile, under the console going
                // up; this cream takes over once it's all here (and covers the console when it's resized, resting). With reduced
                // motion nothing moves: this cream fades over the console
                const move = glide.at(now), over = motion ? +(move === 1) : move;
                if (over !== creamAt) cream.current.style.opacity = creamAt = over;
                const blur = held && !held.back || showing ? 1 : 0;
                if (blurred !== blur) {
                    blurred += (blur - blurred) * (1 - Math.exp(-dt * (motion ? 9 : 30)));
                    if (Math.abs(blur - blurred) < 0.01) blurred = blur;
                    const filter = blurred ? `blur(${(BLUR * blurred).toFixed(2)}px)` : '';
                    if (filter !== blurAt) table.filter = blurAt = filter;
                }

                if (!drag) {
                    pan.x += vel.x * dt;
                    pan.y += vel.y * dt;
                    const f = Math.exp(-dt * 3.2);
                    vel.x *= f;
                    vel.y *= f;
                } else if (now - drag.t > 50) vel.x = vel.y = 0;
                const coast = 1 - Math.exp(-dt * 20);
                pan.x += pend.x * coast;
                pan.y += pend.y * coast;
                pend.x -= pend.x * coast;
                pend.y -= pend.y * coast;
                const k = Math.min(1, dt * 14), step = Math.max(dt, 0.001);
                flow.x += ((pan.x - was.x) / step - flow.x) * k;
                flow.y += ((pan.y - was.y) / step - flow.y) * k;
                was.x = pan.x;
                was.y = pan.y;
                const hover = pointer && !drag && !held && !showing ? under(...pointer) : null;

                // the cells that can show: the window, FAR times over, in the grid's own steps
                const sx = PX * unit, sy = PY * unit, X = (FAR * W) / 2, Y = (FAR * H) / 2;
                let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
                for (const [cx, cy] of [[-X, -Y], [X, -Y], [-X, Y], [X, Y]]) {
                    const dx = cx - pan.x, dy = cy - pan.y, gx = dx * cos + dy * sin, gy = dy * cos - dx * sin;
                    gx0 = Math.min(gx0, gx); gx1 = Math.max(gx1, gx); gy0 = Math.min(gy0, gy); gy1 = Math.max(gy1, gy);
                }
                const seen = new Set();
                for (let b = Math.floor(gy0 / sy); b <= Math.ceil(gy1 / sy); b++) {
                    for (let a = Math.floor(gx0 / sx - b / 2); a <= Math.ceil(gx1 / sx - b / 2); a++) {
                        const gx = (a + b / 2) * sx, gy = b * sy;
                        let x = gx * cos - gy * sin + pan.x, y = gx * sin + gy * cos + pan.y;
                        if (Math.sqrt(Math.sqrt((x / (W / 2)) ** 4 + (y / (H / 2)) ** 4)) > FAR + LAG) continue;
                        const key = `${a},${b}`;
                        const item = items.get(key) ?? items.set(key, take(a, b, key)).get(key);
                        // moving, it trails behind, the more the faster and the further from where it's held (gently capped);
                        // stopped, it settles back without a bounce
                        if (motion) {
                            const lag = (TRAIL * Math.hypot(x - wind[0], y - wind[1])) / 1000, cap = LAG * unit;
                            let ox = -flow.x * lag, oy = -flow.y * lag;
                            const far = Math.hypot(ox, oy) / cap;
                            if (far > 0) { const f = Math.tanh(far) / far; ox *= f; oy *= f; }
                            [item.ox, item.oxV] = spring(item.ox, item.oxV, ox, 160, 25, dt);
                            [item.oy, item.oyV] = spring(item.oy, item.oyV, oy, 160, 25, dt);
                            x += item.ox;
                            y += item.oy;
                        }
                        seen.add(key);
                        const qx = x / (W / 2), qy = y / (H / 2), r = Math.sqrt(Math.sqrt(qx ** 4 + qy ** 4));
                        if (r > FAR) { item.mesh.visible = item.shadow.visible = false; continue; }
                        // the squeeze: past CORE drawn in towards CORE + SOFT, and smaller (along the radius and across it)
                        let pull = 1, size = 1;
                        if (r > CORE) {
                            const th = Math.tanh((r - CORE) / SOFT);
                            pull = (CORE + SOFT * th) / r;
                            size = Math.sqrt((1 - th * th) * pull);
                        }
                        const px = x * pull, py = y * pull, ph = item.phase;
                        let alpha = 1 - clamp((r - 1.15) / (FAR - 1.15));

                        // the move: below its place by the window's height and more (the lower, the later it starts), or
                        // with reduced motion just fading
                        const rise = motion ? (1 - clamp((move - STAGGER * clamp(0.5 - py / H)) / (1 - STAGGER))) * RISE * H : 0;
                        if (!motion) alpha *= move;
                        // one like it just went on the pile: it comes back to its place, softly
                        let back = 1;
                        if (item.back) {
                            back = clamp((time - item.back) / 0.45);
                            if (back === 1) item.back = 0;
                            alpha *= easeOut(back);
                        }

                        // pointed at, it lifts (and tips towards where it's pointed at)
                        [item.lift, item.liftV] = spring(item.lift, item.liftV, hover?.item === item ? 1 : 0, 170, 18, dt);
                        const h = hover?.item === item ? hover : null;
                        const tipX = h ? -(h.ly / (item.pack.h * item.px || 1)) : 0, tipY = h ? h.lx / (item.pack.w * item.px || 1) : 0;
                        const float = motion ? Math.sin(time * 0.9 + ph) : 0;

                        const s = size * (0.9 + 0.1 * easeOut(back)) * (1 + 0.05 * item.lift);
                        item.x = px;
                        item.y = py;
                        item.px = unit * s;
                        item.alpha = alpha;
                        const m = item.mesh;
                        m.position.set(px, py - rise, unit * (0.025 * float + 0.1 * item.lift - 0.5 * (1 - size)));
                        m.rotation.set(
                            -0.3 * qy * pull - (0.6 * item.oy) / unit + (motion ? 0.035 * Math.sin(time * 0.7 + ph * 1.3) : 0) + 0.2 * item.lift * tipX,
                            0.3 * qx * pull + (0.6 * item.ox) / unit + (motion ? 0.035 * Math.sin(time * 0.6 + ph * 0.7) : 0) + 0.2 * item.lift * tipY,
                            TILT + (item.pack.turned ? Math.PI / 2 : 0),
                        );
                        m.scale.setScalar(unit * s);
                        m.material.opacity = alpha;
                        m.visible = alpha > 0.005 && !item.lifted;

                        // its shadow, further off and fainter the higher it is
                        const up = clamp(0.25 * float + item.lift);
                        const sh = item.shadow;
                        sh.position.set(px + unit * s * (0.04 + 0.06 * up), py - rise - unit * s * (0.06 + 0.08 * up), -unit * 0.35);
                        sh.rotation.z = TILT;
                        sh.scale.set((item.pack.w / 0.6) * unit * s * (1 + 0.15 * up), (item.pack.h / 0.6) * unit * s * (1 + 0.15 * up), 1);
                        // (back from being picked up, its shadow comes back softly)
                        let shade = 1;
                        if (item.landed) {
                            shade = clamp((time - item.landed) / 0.3);
                            if (shade === 1) item.landed = 0;
                        }
                        sh.material.opacity = alpha * 0.42 * (1 - 0.4 * up) * shade;
                        sh.visible = m.visible;
                    }
                }
                for (const [key, item] of items) {
                    if (seen.has(key)) continue;
                    item.mesh.visible = item.shadow.visible = false;
                    items.delete(key);
                    spare.push(item);
                }

                // the pack picked up: over the middle (leaning towards the pointer), or back to its place on the table
                const ease = 1 - Math.exp(-dt * (motion ? 6.5 : 30));
                if (held) {
                    const p = held.pose, item = held.item, there = items.get(held.key) === item;
                    if (!held.back) {
                        const [x, y] = middle(room), lean = pointer ?? [0, 0];
                        toward(p, { x, y: y + (motion ? 5 * Math.sin(time * 0.9) : 0), z: 0, rx: 0.075 - 0.15 * clamp(0.5 + lean[1] / H),
                            ry: 0.5 * (clamp(0.5 + lean[0] / W) - 0.5), rz: 0, s: fit(held.cover, room.width * 0.92, room.height * 0.92), spin: 0 }, ease);
                    } else {
                        const goal = there ? poseOf(item.mesh) : { ...p, s: p.s * 0.9 };
                        toward(p, goal, 1 - Math.exp(-dt * (motion ? 9 : 30)));
                        if (!there) held.mesh.material.opacity = clamp(held.mesh.material.opacity - dt * 5);
                        if ((Math.abs(p.x - goal.x) + Math.abs(p.y - goal.y) < 1.5 && Math.abs(p.spin) < 0.03 && Math.abs(p.s - goal.s) < 1)
                            || held.mesh.material.opacity === 0) {
                            // the grid was drawn already this frame, with this one hidden: it shows from this frame on too,
                            // or for a frame it would be nowhere
                            item.lifted = false;
                            item.landed = time;
                            item.mesh.visible = there && item.alpha > 0.005;
                            drop(held.mesh);
                            held = null;
                        }
                    }
                    if (held) place(held.mesh, p);
                }
                // the row: fanned like a hand of cards, each a little over the one on its left (floating),
                // its shadow down and right of it; and the ones leaving it. Nearer the camera than the table, a pack would be seen
                // further out from the window's middle: it's moved in by as much
                const shade = (sh, p, cover, k) => {
                    const pack = packs[cover], w = pack.turned ? pack.h : pack.w, h = pack.turned ? pack.w : pack.h;
                    sh.position.set(p.x + 0.08 * p.s, p.y - 0.1 * p.s, p.z - 0.2 * p.s);
                    sh.rotation.z = p.rz;
                    sh.scale.set((w / 0.6) * p.s, (h / 0.6) * p.s, 1);
                    sh.material.opacity = 0.35 * k * (1 - dark);
                };
                const sunk = motion ? (1 - clamp((move - STAGGER) / (1 - STAGGER))) * RISE * H : 0;
                pile.forEach((entry, i) => {
                    const r = spot, [cx, cy] = middle(r), d = i - (pile.length - 1) / 2, s = fit(entry.cover, r.width * 0.4, r.height * 0.78);
                    const z = i * 0.2 * s, near = 1 - z / camera.position.z;
                    const x = cx + d * r.width * 0.27, y = cy - d * d * r.height * 0.05 + (motion ? 1.5 * Math.sin(time * 1.1 + i * 2) : 0);
                    toward(entry.pose, { x: x * near, y: camera.position.y + (y - camera.position.y) * near, z, rx: 0.1, ry: -0.12, rz: -0.2 * d, s, spin: 0 }, ease);
                    const p = sunk ? { ...entry.pose, y: entry.pose.y - sunk } : entry.pose;
                    place(entry.mesh, p);
                    shade(entry.shadow, p, entry.cover, motion ? 1 : move);
                    entry.mesh.material.opacity = motion ? 1 : move;
                });
                for (let i = gone.length - 1; i >= 0; i--) {
                    // taken off: it rises a little as it fades; lit: it takes off, faster and faster, up out of sight
                    const g = gone[i], f = clamp((time - g.at) / (g.up ? 0.6 : 0.25));
                    const p = { ...g.pose, y: g.pose.y + (g.up ? 0.9 * H * f * f : 30 * easeOut(f)), s: g.pose.s * (1 - (g.up ? 0.15 : 0.3) * easeOut(f)) };
                    place(g.mesh, p);
                    shade(g.shadow, p, g.cover, 1 - f);
                    g.mesh.material.opacity = 1 - f;
                    if (f === 1) { drop(g.mesh); drop(g.shadow); gone.splice(i, 1); }
                }

                // night: it falls as the sky is lit and lifts when it's out. The bursts light the table (the night multiplies
                // what's under it: a lighter colour is more light, around the brightest burst) and the packs in front
                sky.update(dt, time);
                const goal = showing ? 1 : 0;
                if (dark !== goal) {
                    dark += (goal - dark) * (1 - Math.exp(-dt * (showing ? 1.8 : 2.6)));
                    if (Math.abs(goal - dark) < 0.002) dark = goal;
                }
                if (dark > 0 || night.style.opacity !== '0') {
                    const L = sky.light, rgb = [L.r, L.g, L.b].map(v => 1 - Math.exp(-0.7 * v));
                    const tone = f => rgb.map((v, j) => Math.round(255 * Math.min(1, NIGHT[j] + f * v))).join(' ');
                    night.style.opacity = dark ? dark.toFixed(3) : '0';
                    night.style.visibility = dark ? '' : 'hidden';
                    night.style.background = `radial-gradient(circle at ${W / 2 + L.x}px ${innerHeight / 2 - L.y - layerTop}px, rgb(${tone(0.32)}), rgb(${tone(0.1)}) 75%)`;
                    const glow = (rgb[0] + rgb[1] + rgb[2]) / 3, f = 1 - dark + dark * (0.2 + 0.8 * glow);
                    topLights.lamp.intensity = 1.5 * f;
                    topLights.room.intensity = f;
                    top.environmentIntensity = 0.6 * f;
                    topLights.room.color.setRGB(...rgb.map(v => 1 - dark + dark * Math.min(1, 0.3 + v)));
                }

                // all here: the console can rest and the buttons show; all gone: this rests until it's opened again
                if (open && move === 1 && !arrived) {
                    arrived = true;
                    live.current.onShown?.(true);
                    setSettled(true);
                }
                if (!open && move === 0) {
                    running = false;
                    cancelAnimationFrame(raf);
                    root.style.visibility = 'hidden';
                }
                // the row lies on the table (one canvas to draw, not two) but while the table is blurred or it's night, when it's
                // in front. The table isn't drawn once it's all blurred or under the night: it's still, and unseen, there
                const home = blurred > 0 || dark > 0 ? top : scene;
                for (const entry of [...pile, ...gone]) if (entry.mesh.parent !== home) home.add(entry.mesh, entry.shadow);
                if (dark < 0.98 && blurred < 1) renderer.render(scene, camera);
                const ink = held || gone.length || dark > 0 || sky.busy() || (pile.length && home === top);
                if (ink) front.render(top, camera);
                else if (inked) front.clear();
                // empty, it's hidden: the browser would still lay it over the page every frame
                if (ink !== inked) front.domElement.style.visibility = ink ? '' : 'hidden';
                inked = ink;
            };
            wake.current = () => {
                if (running) return;
                running = true;
                last = performance.now();
                raf = requestAnimationFrame(tick);
            };
            cleanup = () => {
                cancelAnimationFrame(raf);
                observer.disconnect();
                removeEventListener('scroll', resize);
                window.removeEventListener('keydown', onKey);
                for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.removeEventListener(type, stir);
                for (const pack of packs) { pack.geometry.dispose(); pack.texture.dispose(); }
                for (const item of [...items.values(), ...spare]) { item.mesh.material.dispose(); item.shadow.material.dispose(); }
                for (const mesh of [held?.mesh, ...[...pile, ...gone].flatMap(entry => [entry.mesh, entry.shadow])]) mesh?.material.dispose();
                for (const each of [scene, top]) each.environment.dispose();
                sky.dispose();
                plane.dispose();
                halo.dispose();
                renderer.dispose();
                front.dispose();
                el.replaceChildren();
            };

            // what the move's first frames would stall on, done now (the packs would jump ahead meanwhile): the labels onto
            // the GPU, the packs' and shadows' shaders compiled, on the table's canvas and in front
            for (const pack of packs) renderer.initTexture(pack.texture);
            const probe = new THREE.Mesh(packs[0].geometry, new THREE.MeshStandardMaterial({ map: packs[0].texture, roughness: 0.5, transparent: true }));
            const probeShadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false }));
            scene.add(probe, probeShadow);
            const warm = [renderer.compileAsync(scene, camera)];
            top.add(probe, probeShadow);   // (moved: the table's were gathered already)
            warm.push(front.compileAsync(top, camera));
            await Promise.all(warm);
            top.remove(probe, probeShadow);
            probe.material.dispose();
            probeShadow.material.dispose();
            if (disposed) return;

            // it can draw: the move starts (if it isn't there already)
            ready.current = true;
            if (glide.at() !== +live.current.open) glide.go(live.current.open, { motion });
            wake.current();

        })().catch(err => {
            console.error('[fireworks]', err);
            el.replaceChildren();
            if (!disposed) onFail?.();
        });

        return () => { disposed = true; wake.current = null; api.current = null; cleanup(); };
    }, []);   // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div ref={layer} role="region" aria-label={t('fireworks')} className={`scene invisible fixed inset-0 z-30 ${settled ? '' : 'pointer-events-none'}`}>
            <div ref={cream} className="fireworks absolute inset-0 opacity-0" />
            <div ref={mount} className={`absolute inset-0 touch-none ${focus < 0 && !showing ? 'cursor-grab' : ''}`} />
            {/* (fixed: on iOS the layer runs above the window, under Safari's bar) a pack picked up sits here */}
            <div ref={stage} className="pointer-events-none fixed inset-x-6 bottom-64 top-16" />
            {focus >= 0 && (
                <div key={focus} className="settle pointer-events-none fixed inset-x-0 bottom-36 flex justify-center px-6">
                    <button type="button" onClick={() => api.current?.add()}
                        className="pointer-events-auto rounded-full bg-[#4a3f30] px-5 py-2 text-sm font-black text-white shadow-lg active:translate-y-px">
                        {t('fireworks_add')}
                    </button>
                </div>
            )}
            {/* the row, bottom right (the packs are drawn on it by the scene, under what's over its foot): a tap takes the last
                one off. Over its foot, how many are there yet, or with three the button that lights them */}
            <div className="pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 h-32 w-44 sm:h-40 sm:w-56">
                <button ref={heap} type="button" disabled={!picked.length || showing} onClick={() => api.current?.remove()}
                    aria-label={picked.length ? t('fireworks_remove_named', { name: nameOf(picked[picked.length - 1]) }) : undefined}
                    className="pointer-events-auto absolute inset-0 disabled:pointer-events-none" />
                <div className={`${settled ? '' : 'leave'} absolute inset-x-0 bottom-3 flex justify-center`}>
                    {picked.length === 3 && !showing && focus < 0 ? (
                        <button key="go" type="button" onClick={() => api.current?.launch()}
                            className="settle pointer-events-auto rounded-full bg-[#ea580c] px-6 py-2.5 text-lg font-black leading-none tracking-tight text-white shadow-[0_4px_0_#9a3412,0_10px_24px_rgb(154_52_18/0.35)] transition-[transform,box-shadow] duration-100 active:translate-y-[3px] active:shadow-[0_1px_0_#9a3412,0_4px_12px_rgb(154_52_18/0.3)]">
                            {t('fireworks_launch')}
                        </button>
                    ) : picked.length > 0 && picked.length < 3 && (
                        <p key={picked.length} className="settle rounded-full bg-white/90 px-3 py-1 text-xs font-extrabold text-[#4a3f30] shadow">
                            {t('fireworks_pick', { n: picked.length })}
                        </p>
                    )}
                </div>
            </div>
            <button type="button" onClick={onClose}
                className={`${settled ? 'settle' : 'leave'} fixed left-4 top-[max(1rem,env(safe-area-inset-top))] flex items-center gap-1 rounded-full border border-[#8a7a62] bg-white/90 py-1.5 pl-2.5 pr-4 text-sm font-black text-[#4a3f30] shadow-lg active:translate-y-px`}>
                <FiChevronLeft size={14} strokeWidth={3} />{t('fireworks_back')}
            </button>
        </div>
    );
}
