import { useEffect, useLayoutEffect, useRef } from 'react';
import { FiChevronLeft } from 'react-icons/fi';
import { canvasTexture, studio } from './Handheld';

// /fireworks: an endless grid of firework packs lying on a cream table, tilted, each row half a step along from the last.
// As on a watch's app grid, the packs are full size in the middle of the window and get smaller, and drawn in, towards
// its edges, where they fade out; the ones coming in fade in the same way, so the grid has no end. They float; while the
// grid moves they trail behind where it's held, the further off the more (grass in the wind), and settle when it stops;
// they turn their sides out towards the edges; a press knocks one back on a spring, as on the console.
// Drag, swipe, the wheel (two fingers) or the arrows move it; Esc or the chip goes back.
// `open` brings it in: the table opens as a circle from `origin` (where the head was tapped; without, it's just there)
// and the packs land from there outwards; closing plays it backwards, into the same point. onShown(true) once it covers
// the window (the console can rest), onShown(false) as it starts to go.
export const COVERS = ['air-travel', 'atomic', 'beast-crackers', 'big-apple-bomb', 'black-bat', 'cherry', 'double-voice', 'eagle-rocket', 'hot-giraffe',
    'kwong-man-loong', 'mad-dog', 'magical-shots', 'phoenix-rocket', 'poha', 'super-charged', 'super-flash', 'thunder-bomb', 'wong-kwong-hing'];
const url = name => `/covers/${name}.webp`;   // made by scripts/covers.mjs
// fetched ahead (the head is being tapped): the textures then come from the cache
export const preload = () => COVERS.forEach(name => { new Image().src = url(name); });

const TILT = -0.24;                 // the grid's tilt (radians)
const PX = 1.12, PY = 1.56;         // the grid's step along a row and between rows, in packs (a pack's long side is about 1)
const DEPTH = 0.14;                 // a pack's thickness
const CORE = 0.28, SOFT = 0.86;      // the squeeze: full size within CORE of the window's half size, then drawn in towards CORE + SOFT
const FAR = 1.9;                    // where (before the squeeze) a pack has faded out
const FOV = 22;
const TRAIL = 0.035;                // moving, a pack trails behind by its speed times this (seconds) for every 1000 px from where it's held
const LAG = 0.25;                   // and at most this far (in packs)
const EASE = 'cubic-bezier(0.77, 0, 0.175, 1)';      // globals.css --ease-in-out: the table opening
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';    // globals.css --ease: the table closing, and the reduced-motion fade

const clamp = x => Math.max(0, Math.min(1, x));
const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);
const easeBack = x => { const u = clamp(x) - 1; return 1 + 2.5 * u * u * u + 1.5 * u * u; };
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

export default function Fireworks({ open, origin, label, back, onShown, onClose, onFail }) {
    const layer = useRef(null);
    const mount = useRef(null);
    const wake = useRef(null);
    const clip = useRef(null);
    const first = useRef(true);
    const live = useRef({});
    live.current = { open, origin, onShown, onClose };

    // the table opens as a circle from the origin, slowly (the packs land from there); it closes into it, quickly from the
    // first frame. A change of mind halfway goes on from where the circle is. Reduced motion: a short fade instead
    useLayoutEffect(() => {
        const el = layer.current, motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const instant = first.current && !origin;
        first.current = false;
        wake.current?.();
        el.style.visibility = 'visible';
        if (!open) onShown?.(false);
        if (instant) return void onShown?.(true);
        const { width: w, height: h, top } = el.getBoundingClientRect();
        const x = origin?.x ?? w / 2, y = (origin?.y ?? innerHeight / 2) - top, r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
        // how open it is now, 0 to 1 (read before the running animation is cancelled)
        const prev = clip.current, style = getComputedStyle(el);
        const now = prev?.playState === 'running'
            ? motion ? parseFloat(style.clipPath.match(/circle\(([\d.]+)px/)?.[1]) / r : parseFloat(style.opacity)
            : NaN;
        const from = Number.isFinite(now) ? Math.min(1, now) : open ? 0 : 1, to = open ? 1 : 0;
        prev?.cancel();
        const frames = motion
            ? { clipPath: [`circle(${from * r}px at ${x}px ${y}px)`, `circle(${to * r}px at ${x}px ${y}px)`] }
            : { opacity: [from, to] };
        const duration = Math.max(120, (motion ? (open ? 760 : 420) : 200) * Math.abs(to - from));
        const anim = (clip.current = el.animate(frames, { duration, easing: motion && open ? EASE : EASE_OUT, fill: 'both' }));
        anim.onfinish = () => {
            // open, it lets go of the circle (a bigger window later isn't cut off); shut, it hides first
            if (open) onShown?.(true);
            else el.style.visibility = 'hidden';
            anim.cancel();
        };
    }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const el = mount.current, root = layer.current;
        const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let disposed = false, cleanup = () => {};

        (async () => {
            const THREE = await import('three');
            const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            const loader = new THREE.TextureLoader();
            const textures = await Promise.all(COVERS.map(name => loader.loadAsync(url(name))));
            if (disposed) return renderer.dispose();
            renderer.toneMapping = THREE.NeutralToneMapping;
            renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
            el.appendChild(renderer.domElement);
            const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

            // each label's pack, the same area whatever its shape; the wide ones lie turned, long side up like the rest
            const packs = textures.map(texture => {
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.anisotropy = anisotropy;
                const aspect = texture.image.width / texture.image.height, turned = aspect > 1, narrow = turned ? 1 / aspect : aspect;
                const long = Math.min(1.08, Math.sqrt(0.56 / narrow)), short = long * narrow;
                return { texture, turned, w: short, h: long, geometry: turned ? packGeometry(THREE, long, short) : packGeometry(THREE, short, long) };
            });

            const scene = new THREE.Scene();
            const pmrem = new THREE.PMREMGenerator(renderer);
            const env = pmrem.fromEquirectangular(studio(THREE)).texture;
            scene.environment = env;
            scene.environmentIntensity = 0.6;
            // a warm lamp high on the left (the shadows fall down and right) and the room's light
            const lamp = new THREE.DirectionalLight('#fff3e2', 1.5);
            lamp.position.set(-0.5, 0.8, 1);
            scene.add(lamp, new THREE.HemisphereLight('#ffffff', '#cdbb9c', 1));
            const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1);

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
            const take = (a, b) => {
                const item = spare.pop() ?? (() => {
                    const mesh = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ map: halo, roughness: 0.5, transparent: true }));
                    const shadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false }));
                    shadow.renderOrder = -1;
                    scene.add(mesh, shadow);
                    return { mesh, shadow };
                })();
                const pack = (item.pack = packs[coverOf(a, b)]);
                item.mesh.geometry = pack.geometry;
                item.mesh.material.map = pack.texture;
                item.mesh.visible = item.shadow.visible = true;
                return Object.assign(item, { phase: hash(a, b) * Math.PI * 2, lift: 0, liftV: 0, knock: 0, knockV: 0, kx: 0, ky: 0, ox: 0, oxV: 0, oy: 0, oyV: 0 });
            };

            // the canvas, and in it the window (all of it but on iOS, where the layer runs under Safari's bars)
            let W = 1, H = 1, unit = 1;
            const resize = () => {
                const w = el.clientWidth, h = el.clientHeight, seen = innerHeight, top = root.getBoundingClientRect().top;
                W = w;
                H = Math.min(h, seen);
                // a pack's long side: about a third of the window's short side
                unit = Math.max(150, Math.min(270, 0.34 * Math.min(W, H)));
                renderer.setSize(w, h);
                camera.aspect = w / h;
                // one unit is one CSS pixel at the table; the window's middle is the world's origin
                const dist = h / 2 / Math.tan((FOV * Math.PI) / 360);
                camera.position.set(0, -top + seen / 2 - h / 2, dist);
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
                    if (item.alpha < 0.3) continue;
                    const dx = x - item.x, dy = y - item.y, lx = dx * cos + dy * sin, ly = dy * cos - dx * sin;
                    if (Math.abs(lx) < (item.pack.w / 2) * item.px && Math.abs(ly) < (item.pack.h / 2) * item.px) return { item, lx, ly };
                }
                return null;
            };
            const world = (cx, cy) => [cx - W / 2, innerHeight / 2 - cy];

            const onDown = e => {
                if (e.button > 0) return;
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
                // a tap knocks the pack under it back where it was pressed; a drag lets go with its speed (none if held still)
                if (drag.moved < 6) {
                    const hit = under(...world(e.clientX, e.clientY));
                    if (hit) Object.assign(hit.item, { knockV: hit.item.knockV + 9, kx: hit.lx / (hit.item.pack.w * hit.item.px), ky: hit.ly / (hit.item.pack.h * hit.item.px) });
                }
                if (performance.now() - drag.t > 80) vel.x = vel.y = 0;
                drag = null;
                el.style.cursor = '';
            };
            const onLeave = () => { pointer = null; };
            const onWheel = e => {
                e.preventDefault();
                const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? H : 1;
                pend.x -= e.deltaX * k;
                pend.y += e.deltaY * k;
                vel.x = vel.y = 0;
                wind = world(e.clientX, e.clientY);
            };
            const onKey = e => {
                if (!live.current.open) return;
                if (e.key === 'Escape') return live.current.onClose?.();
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

            // coming in, the packs land from the origin outwards; going, they leave from the outside in
            let raf = 0, running = false, last = 0, shown = null, show = null;
            const spring = (x, v, goal, k, c, dt) => { v += ((goal - x) * k - v * c) * dt; return [x + v * dt, v]; };
            const tick = now => {
                raf = requestAnimationFrame(tick);
                const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)), time = now / 1000;
                last = now;
                const { open, origin } = live.current;
                if (open !== shown) {
                    shown = open;
                    const [x, y] = origin ? world(origin.x, origin.y) : [0, 0];
                    show = { open, start: time, x, y };
                }

                if (!drag) {
                    pan.x += vel.x * dt;
                    pan.y += vel.y * dt;
                    const f = Math.exp(-dt * 3.2);
                    vel.x *= f;
                    vel.y *= f;
                } else if (now - drag.t > 50) vel.x = vel.y = 0;
                const glide = 1 - Math.exp(-dt * 20);
                pan.x += pend.x * glide;
                pan.y += pend.y * glide;
                pend.x -= pend.x * glide;
                pend.y -= pend.y * glide;
                const k = Math.min(1, dt * 14), step = Math.max(dt, 0.001);
                flow.x += ((pan.x - was.x) / step - flow.x) * k;
                flow.y += ((pan.y - was.y) / step - flow.y) * k;
                was.x = pan.x;
                was.y = pan.y;
                const hover = pointer && !drag ? under(...pointer) : null;

                // the cells that can show: the window, FAR times over, in the grid's own steps
                const sx = PX * unit, sy = PY * unit, X = (FAR * W) / 2, Y = (FAR * H) / 2;
                let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
                for (const [cx, cy] of [[-X, -Y], [X, -Y], [-X, Y], [X, Y]]) {
                    const dx = cx - pan.x, dy = cy - pan.y, gx = dx * cos + dy * sin, gy = dy * cos - dx * sin;
                    gx0 = Math.min(gx0, gx); gx1 = Math.max(gx1, gx); gy0 = Math.min(gy0, gy); gy1 = Math.max(gy1, gy);
                }
                const seen = new Set(), span = Math.hypot(W, H) / 2;
                let landing = false;
                for (let b = Math.floor(gy0 / sy); b <= Math.ceil(gy1 / sy); b++) {
                    for (let a = Math.floor(gx0 / sx - b / 2); a <= Math.ceil(gx1 / sx - b / 2); a++) {
                        const gx = (a + b / 2) * sx, gy = b * sy;
                        let x = gx * cos - gy * sin + pan.x, y = gx * sin + gy * cos + pan.y;
                        if (Math.sqrt(Math.sqrt((x / (W / 2)) ** 4 + (y / (H / 2)) ** 4)) > FAR + LAG) continue;
                        const key = `${a},${b}`;
                        const item = items.get(key) ?? items.set(key, take(a, b)).get(key);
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

                        // landing (or leaving): from the origin outwards, or from the edges in
                        let land = 1;
                        if (show) {
                            const d = Math.min(1.2, Math.hypot(px - show.x, py - show.y) / span), t = time - show.start;
                            land = !motion ? 1 : show.open ? clamp((t - 0.15 - d * 0.5) / 0.6) : 1 - clamp((t - (1.2 - d) * 0.1) / 0.25);
                            if (show.open ? land < 1 : land > 0) landing = true;
                        }
                        alpha *= clamp(land * 3);
                        const fall = 1 - easeOut(land);

                        // pointed at, it lifts; knocked, it sinks and tips back where it was pressed, then springs up
                        [item.lift, item.liftV] = spring(item.lift, item.liftV, hover?.item === item ? 1 : 0, 170, 18, dt);
                        [item.knock, item.knockV] = spring(item.knock, item.knockV, 0, 260, 13, dt);
                        const h = hover?.item === item ? hover : null;
                        const tipX = h ? -(h.ly / (item.pack.h * item.px || 1)) : 0, tipY = h ? h.lx / (item.pack.w * item.px || 1) : 0;
                        const float = motion ? Math.sin(time * 0.9 + ph) : 0;

                        const s = size * (0.55 + 0.45 * easeBack(land)) * (1 + 0.05 * item.lift);
                        item.x = px;
                        item.y = py;
                        item.px = unit * s;
                        item.alpha = alpha;
                        const spin = fall * (ph > Math.PI ? 0.5 : -0.5);
                        const m = item.mesh;
                        m.position.set(px, py, unit * (0.025 * float + 0.1 * item.lift - 0.12 * item.knock + 0.9 * fall - 0.5 * (1 - size)));
                        m.rotation.set(
                            -0.3 * qy * pull - (0.6 * item.oy) / unit + (motion ? 0.035 * Math.sin(time * 0.7 + ph * 1.3) : 0) + 0.2 * item.lift * tipX - 0.35 * item.knock * item.ky,
                            0.3 * qx * pull + (0.6 * item.ox) / unit + (motion ? 0.035 * Math.sin(time * 0.6 + ph * 0.7) : 0) + 0.2 * item.lift * tipY + 0.35 * item.knock * item.kx,
                            TILT + spin + (item.pack.turned ? Math.PI / 2 : 0),
                        );
                        m.scale.setScalar(unit * s);
                        m.material.opacity = alpha;
                        m.visible = alpha > 0.005;

                        // its shadow, further off and fainter the higher it is
                        const up = clamp(0.25 * float + item.lift + fall);
                        const sh = item.shadow;
                        sh.position.set(px + unit * s * (0.04 + 0.06 * up), py - unit * s * (0.06 + 0.08 * up), -unit * 0.35);
                        sh.rotation.z = TILT + spin;
                        sh.scale.set((item.pack.w / 0.6) * unit * s * (1 + 0.15 * up), (item.pack.h / 0.6) * unit * s * (1 + 0.15 * up), 1);
                        sh.material.opacity = alpha * 0.42 * (1 - 0.4 * up);
                        sh.visible = m.visible;
                    }
                }
                for (const [key, item] of items) {
                    if (seen.has(key)) continue;
                    item.mesh.visible = item.shadow.visible = false;
                    items.delete(key);
                    spare.push(item);
                }
                if (show && !landing) {
                    // gone: rest until it's opened again
                    if (!show.open) { running = false; cancelAnimationFrame(raf); }
                    show = null;
                }
                renderer.render(scene, camera);
            };
            wake.current = () => {
                if (running) return;
                running = true;
                last = performance.now();
                raf = requestAnimationFrame(tick);
            };
            wake.current();

            cleanup = () => {
                cancelAnimationFrame(raf);
                observer.disconnect();
                removeEventListener('scroll', resize);
                window.removeEventListener('keydown', onKey);
                for (const pack of packs) { pack.geometry.dispose(); pack.texture.dispose(); }
                for (const item of [...items.values(), ...spare]) { item.mesh.material.dispose(); item.shadow.material.dispose(); }
                plane.dispose();
                halo.dispose();
                env.dispose();
                pmrem.dispose();
                renderer.dispose();
                el.replaceChildren();
            };
        })().catch(err => {
            console.error('[fireworks]', err);
            el.replaceChildren();
            if (!disposed) onFail?.();
        });

        return () => { disposed = true; wake.current = null; cleanup(); };
    }, []);   // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div ref={layer} role="region" aria-label={label} className="fireworks scene fixed inset-0 z-30">
            <div ref={mount} className="absolute inset-0 cursor-grab touch-none" />
            <button type="button" onClick={onClose}
                className="pixel fixed left-4 top-[max(1rem,env(safe-area-inset-top))] flex items-center gap-1 rounded-full border border-[#8a7a62] bg-white/90 py-1.5 pl-2.5 pr-4 text-sm text-[#4a3f30] shadow-lg active:translate-y-px">
                <FiChevronLeft size={14} strokeWidth={3} />{back}
            </button>
        </div>
    );
}
