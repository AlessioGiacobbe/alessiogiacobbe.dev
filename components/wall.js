// The camera's photos, hung on the wall behind the consoles, for Handheld's scene: each from a pin, at a place by the console
// that was in front when it was hung, so they go with it (smaller and further off in the carousel, away with it when another
// is picked). Drawn before the consoles, which cover them. Pointed at (or tapped), a photo has its two buttons, save and
// delete, on its bottom edge; dragged, it's in front of everything, and let go it's back on the wall, clear of the console
// (with no room for that, on a phone, it stays in front: `over`).
// A photo (the page's, GameBoyCamera's Print makes it): { src, name, rect (where it came out, px), up, save, gone, and what
// Print's own buttons, for the keyboard, set: lit, toss }
const Z = -0.75;                                // the wall
const KEYS = { save: [10, 73], gone: [79, 142], top: 134, bottom: 156 }, DOTS = [152, 164];   // the buttons, in the photo's dots

const within = (x, a, b) => Math.max(a, Math.min(b, x));

export function makeWall(THREE, { motion, halo, env, penScene, renderers, anisotropy, font }) {
    const scene = new THREE.Scene(), square = new THREE.PlaneGeometry(1, 1), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -Z);
    const flat = map => new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    const canvas = (w, h, draw) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
        draw(c.getContext('2d'));
        const map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = anisotropy;
        return map;
    };
    // the pin: a real one's shape (a head, a waist, a collar, the needle) in the consoles' light, drawn once to a picture, its
    // needle's point in the middle, with its shadow on the paper
    const pinMap = canvas(256, 256, g => {
        const [gl] = renderers, stage = new THREE.Scene(), pin = new THREE.Group(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        const turned = [[0, 0.2], [0.3, 0.2], [0.33, 0.22], [0.34, 0.25], [0.32, 0.29], [0.2, 0.34], [0.165, 0.4], [0.16, 0.5], [0.175, 0.62], [0.22, 0.7], [0.27, 0.74], [0.29, 0.78], [0.285, 0.83], [0.25, 0.86], [0, 0.875]];
        const body = new THREE.LatheGeometry(new THREE.SplineCurve(turned.map(p => new THREE.Vector2(...p))).getPoints(90), 64), needle = new THREE.CylinderGeometry(0.022, 0.006, 0.24, 12).translate(0, 0.12, 0);
        const plastic = new THREE.MeshPhysicalMaterial({ color: '#c4161c', roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.15 }), steel = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.25 });
        const sun = new THREE.DirectionalLight('#fff1df', 2.2);
        sun.position.set(-2, 3, 3);
        pin.add(new THREE.Mesh(body, plastic), new THREE.Mesh(needle, steel));
        pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.34, 0.62, 0.7).normalize());
        stage.add(pin, sun);
        stage.environment = env;
        eye.position.z = 5;
        const size = 256 / gl.getPixelRatio(), was = gl.getSize(new THREE.Vector2());
        gl.setSize(size, size, false);
        gl.clear();
        gl.render(stage, eye);
        g.save();
        const soft = g.createRadialGradient(0, 0, 0, 0, 0, 56);   // (no `filter`: older Safaris don't have it)
        [[0, 0.45], [0.6, 0.36], [0.85, 0.1], [1, 0]].forEach(([at, a]) => soft.addColorStop(at, `rgb(20 14 10 / ${a})`));
        g.fillStyle = soft;
        g.translate(128, 128); g.rotate(0.62); g.translate(44, 0); g.scale(1, 0.56);
        g.fillRect(-56, -56, 112, 112);
        g.restore();
        g.drawImage(gl.domElement, 0, 0, 256, 256);
        gl.setSize(was.x, was.y, false);
        for (const it of [body, needle, plastic, steel]) it.dispose();
    });
    const pinMaterial = flat(pinMap);
    // the bottom edge with its buttons, the same for all, in the page's language; one of them pressed (`down`), or none
    const keysMaps = new Map();
    let keysFor = '';
    const keysOf = (labels, down) => {
        if (labels.join() !== keysFor) { keysMaps.forEach(map => map.dispose()); keysMaps.clear(); keysFor = labels.join(); }
        if (!keysMaps.has(down)) keysMaps.set(down, canvas(608, 144, g => {
            g.scale(4, 4);
            g.fillStyle = '#faf8f3'; g.fillRect(0, 0, 152, 36);
            ['save', 'gone'].forEach((key, i) => {
                const [a, b] = KEYS[key], on = key === down, y = KEYS.top - 128 + (on ? 1.5 : 0), h = KEYS.bottom - KEYS.top;
                for (const [colour, dy] of on ? [['#dfdacf', 0]] : [['#bdb7aa', 1.5], ['#e9e5dc', 0]]) { g.fillStyle = colour; g.beginPath(); g.roundRect(a, y + dy, b - a, h, 4); g.fill(); }
                g.font = `800 9.5px ${font}`;
                g.textBaseline = 'middle';
                const x = (a + b - g.measureText(labels[i]).width - 13) / 2, m = y + h / 2;
                g.fillStyle = g.strokeStyle = '#3a383c';
                g.fillText(labels[i], x + 13, m + 0.7);
                g.lineWidth = 1.5; g.lineCap = g.lineJoin = 'round';
                g.stroke(new Path2D(i ? `M${x} ${m - 3}h9M${x + 3} ${m - 3}v-1.5h3v1.5M${x + 1.2} ${m - 3}l.6 8h5.4l.6 -8` : `M${x + 4.5} ${m - 5}v6M${x + 2} ${m - 1.2}l2.5 2.5l2.5 -2.5M${x} ${m + 2}v2.7h9v-2.7`));
            });
        }));
        return keysMaps.get(down);
    };

    const shots = new Map(), v = new THREE.Vector3();
    let front = 0, hover = null, over = null, tapped = null, held = null, pressed = null, moving = false, inFront = false;
    const spring = (x, vel, goal, k, c, dt) => { vel += ((goal - x) * k - vel * c) * dt; return [x + vel * dt, vel]; };
    const askew = () => (Math.random() < 0.5 ? -1 : 1) * (0.035 + Math.random() * 0.08);
    // where a point of the view (ndc, set on the raycaster) is on the wall
    const onWall = ray => ray.ray.intersectPlane(plane, v.clone());

    const hang = (photo, spot) => {
        const image = new Image(), map = new THREE.Texture(image), group = new THREE.Group(), sheet = new THREE.Mesh(square, flat(map));
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = anisotropy;
        const s = { photo, group, sheet, map, shadow: new THREE.Mesh(square, flat(halo)), keys: new THREE.Mesh(square, flat(null)), pin: new THREE.Mesh(square, pinMaterial),
            up: 0, veil: 0, clearing: false,
            ready: false, w: 1, x: 0, y: 0, vx: 0, vy: 0, toX: 0, toY: 0, turn: 0, spin: 0, tilt: askew(), over: false, lit: 0, fall: 0, z: ++front, told: false };
        image.onload = () => {
            map.needsUpdate = true;
            for (const r of renderers) r.initTexture(map);
            spot(s);
            s.ready = true;
        };
        image.src = photo.src;
        group.add(s.shadow, sheet, s.keys, s.pin);
        shots.set(photo, s);
        scene.add(group);
    };
    const drop = s => {
        s.group.removeFromParent();
        for (const o of [s.shadow, s.sheet, s.keys]) o.material.dispose();
        s.map.dispose();
        shots.delete(s.photo);
        if (hover === s) hover = null;
        if (tapped === s) tapped = null;
        if (held?.s === s) held = null;
    };

    return {
        scene,
        get moving() { return moving; },
        get held() { return !!held; },
        get inFront() { return inFront; },   // one's on the top canvas
        // what's pointed at: 'photo', or one of its buttons
        get over() { return held ? null : hover && (over ?? 'photo'); },
        // the photo under the pointer, nothing being in front of it (`blocked`, asked only if there is one)
        point(ray, blocked) {
            const p = shots.size && onWall(ray);
            hover = over = null;
            if (!p) return null;
            for (const s of [...shots.values()].sort((a, b) => b.over - a.over || b.z - a.z)) {
                if (!s.ready || s.fall) continue;
                const { x, y } = s.group.worldToLocal(p.clone()), dx = (x / s.w + 0.5) * DOTS[0], dy = (-y / s.w) * DOTS[0];
                if (dx < 0 || dx > DOTS[0] || dy < 0 || dy > DOTS[1]) continue;
                if (!s.over && !s.clearing && blocked()) return null;
                hover = s;
                if (dy > KEYS.top - 3 && dy < KEYS.bottom + 4) over = ['save', 'gone'].find(k => dx > KEYS[k][0] - 2 && dx < KEYS[k][1] + 2) ?? null;
                return s;
            }
            return null;
        },
        // a press on it (just pointed at); true if it took it
        down(ray, e) {
            const s = hover;
            if (!s) { tapped = null; return false; }
            // (on a touch screen its buttons are there once it's been tapped)
            if (over && (e.pointerType !== 'touch' || tapped === s)) { pressed = { s, key: over }; return true; }
            const p = onWall(ray);
            s.z = ++front;
            held = { s, id: e.pointerId, dx: s.group.position.x - p.x, dy: s.group.position.y - p.y, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', moved: false };
            return true;
        },
        move(e) { if (held && e.pointerId === held.id && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 4) held.moved = true; },
        // let go: what the click after it should do, if anything (a download wants the visitor's own click)
        up() {
            const was = pressed, h = held;
            pressed = held = null;
            if (h) {
                if (h.moved) { h.s.tilt = askew(); h.s.settle = true; tapped = null; }
                else tapped = h.touch && tapped !== h.s ? h.s : null;
            }
            if (!was || hover !== was.s || over !== was.key) return null;
            return was.key === 'save' ? was.s.photo.save : () => { was.s.photo.toss = true; };
        },
        // each frame. `ray`: the pointer's; `at(k, i)`: where a console is on the wall (its middle), `here`: the one in front
        // ([k, i]); `zoom`: the consoles' size; `toWall(x, y)`: a point of the page on it; `view`, `bodies`: the window, and the
        // console in front and the camera in it, on the wall ({ x, y, w, h }: middle, half sizes); `still`: it's browsing, nothing's picked up
        update(dt, { photos, labels, ray, at, here, zoom, toWall, view, bodies, still }) {
            moving = inFront = false;
            for (const s of [...shots.values()]) if (!photos.includes(s.photo)) drop(s);
            for (const photo of photos) if (!shots.has(photo)) hang(photo, s => {
                // it's hung where the printer left it, as big as it was there
                const { x, y, w } = photo.rect, a = toWall(x, y), b = toWall(x + w, y);
                s.w = (b.x - a.x) / zoom;
                place(s, (a.x + b.x) / 2, a.y);
                s.settle = true;
            });
            // a place on the wall, by the console in front
            const place = (s, x, y) => {
                const o = at(...here);
                s.by = here;
                s.x = s.toX = (x - o.x) / zoom;
                s.y = s.toY = (y - o.y) / zoom;
            };
            if (still && held) { held = null; }
            for (const s of shots.values()) {
                if (!s.ready) continue;
                const h = (s.w * DOTS[1]) / DOTS[0], holding = held?.s === s && held.moved;
                if (holding) {
                    const p = onWall(ray), from = s.group.position.x, fromY = s.group.position.y, k = Math.min(1, dt * 20);
                    if (p) place(s, p.x + held.dx, p.y + held.dy);
                    // (as fast as the hand, for when it's let go)
                    s.vx += ((o => (o.x + s.x * zoom - from) / zoom / Math.max(dt, 0.001))(at(...s.by)) - s.vx) * k;
                    s.vy += ((o => (o.y + s.y * zoom - fromY) / zoom / Math.max(dt, 0.001))(at(...s.by)) - s.vy) * k;
                    // it trails after the hand
                    if (motion && p) s.spin += within((p.x + held.dx - from) * -6, -1.2, 1.2);
                } else if (s.settle) {
                    // in the window, and not lost behind the console: out to the nearest side where most of it shows
                    s.settle = false;
                    const o = at(...s.by), sw = (s.w * zoom) / 2, sh = (h * zoom) / 2;
                    const fit = (x, y) => [within(x, view.x - view.w + sw, view.x + view.w - sw), within(y, view.y - view.h + sh, view.y + view.h - sh)];
                    const [body] = bodies;
                    const hidden = ([x, y]) => bodies.reduce((sum, body) => sum + (Math.max(0, Math.min(x + sw, body.x + body.w) - Math.max(x - sw, body.x - body.w)) * Math.max(0, Math.min(y + sh, body.y + body.h) - Math.max(y - sh, body.y - body.h))) / (4 * sw * sh), 0);
                    // (its middle, and on a little the way it was thrown)
                    const throwOf = v => (motion ? within(v * 0.1, -0.7, 0.7) : 0);
                    const x = o.x + (s.x + throwOf(s.vx)) * zoom, y = o.y + (s.y + throwOf(s.vy)) * zoom - sh;
                    let to = fit(x, y);
                    s.over = false;
                    if (hidden(to) > 0.45) {
                        const ways = [[body.x - body.w - sw * 0.2, y], [body.x + body.w + sw * 0.2, y], [x, body.y + body.h + sh * 0.2], [x, body.y - body.h - sh * 0.2]].map(p => fit(...p));
                        const far = p => Math.hypot(p[0] - x, p[1] - y), clear = ways.filter(p => hidden(p) <= 0.45);
                        s.over = !clear.length;
                        s.clearing = !s.over;   // it stays in front till it's out from over the console
                        if (!s.over) to = clear.sort((a, b) => far(a) - far(b))[0];
                    }
                    s.toX = (to[0] - o.x) / zoom;
                    s.toY = (to[1] + sh - o.y) / zoom;
                    if (motion) s.spin += (s.tilt > s.turn ? 1 : -1) * 2.2;
                }
                if (motion) {
                    if (!holding) [s.x, s.vx] = spring(s.x, s.vx, s.toX, 90, 16, dt);
                    if (!holding) [s.y, s.vy] = spring(s.y, s.vy, s.toY, 90, 16, dt);
                    [s.turn, s.spin] = spring(s.turn, s.spin, holding ? 0 : s.tilt, 70, holding ? 9 : 4.5, dt);
                } else { s.x = s.toX; s.y = s.toY; s.turn = s.tilt; }
                if (holding || Math.hypot(s.toX - s.x, s.toY - s.y) < 0.08) s.clearing = false;
                s.up += ((holding ? 1 : 0) - s.up) * (motion ? Math.min(1, dt * 18) : 1);
                // thrown away, it comes off its pin and drops (reduced motion: it fades)
                if (s.photo.toss) {
                    s.fall += dt / (motion ? 0.32 : 0.15);
                    if (s.fall >= 1) { s.photo.toss = false; s.photo.gone(); s.group.visible = false; continue; }
                }
                const drops = motion ? s.fall * s.fall : 0, o = at(...s.by);
                s.group.position.set(o.x + s.x * zoom, o.y + s.y * zoom - drops * view.h * 0.8, Z);
                s.group.rotation.z = s.turn + drops * (s.turn < 0 ? -0.3 : 0.3);
                s.group.scale.setScalar(zoom * (1 + 0.04 * s.up));
                const want = !still && !held && (hover === s || tapped === s || s.photo.lit) ? 1 : 0;
                s.lit += (want - s.lit) * (motion ? Math.min(1, dt * 18) : 1);
                // the pin's a little under its top edge, which is the origin's height: it swings from there
                s.sheet.scale.set(s.w, h, 1);
                s.sheet.position.set(0, -h / 2, 0);
                s.shadow.scale.set((s.w / 0.6) * 1.04, (h / 0.6) * 1.04, 1);
                s.shadow.position.set(0.02, -h / 2 - (0.05 + 0.09 * s.up), 0);
                s.keys.scale.set(s.w, (s.w * 36) / DOTS[0], 1);
                s.keys.position.set(0, -h + (s.w * 18) / DOTS[0], 0);
                s.keys.visible = s.lit > 0.01;
                const map = s.keys.visible ? keysOf(labels, pressed?.s === s && hover === s && over === pressed.key ? over : null) : s.keys.material.map;
                if (map !== s.keys.material.map) { s.keys.material.map = map; s.keys.material.needsUpdate = true; }
                s.pin.scale.setScalar(s.w * 0.24);
                s.pin.position.set(0, -s.w * 0.045, 0);
                s.pin.visible = !holding && !s.fall;
                [s.shadow, s.sheet, s.keys, s.pin].forEach((m, i) => { m.renderOrder = s.z * 4 + i; });
                // in front, or on the wall: the one that hangs over the console (`over`) fades from one to the other
                let parent = holding || s.clearing || (s.over && !still) ? penScene : scene;
                const fades = s.over && !holding && s.told && parent !== s.group.parent;
                s.veil = within(s.veil + (fades ? dt : -dt) / 0.12, 0, 1);
                if (fades && s.veil < 1) parent = s.group.parent;
                const seen = (1 - s.fall) * (1 - s.veil);
                s.sheet.material.opacity = seen;
                s.shadow.material.opacity = (0.4 + 0.05 * s.up) * seen;
                s.keys.material.opacity = s.lit * seen;
                s.pin.visible &&= s.veil < 0.5;
                inFront ||= parent === penScene;
                if (s.group.parent !== parent) parent.add(s.group);
                s.group.updateMatrixWorld(true);
                moving ||= holding || s.fall > 0 || s.veil > 0 || s.up > 0.01 || Math.abs(s.vx) + Math.abs(s.vy) + Math.abs(s.spin) > 0.01 || Math.abs(want - s.lit) > 0.01;
                // (seen: Print's own can go)
                if (s.told === true) { s.told = 'up'; s.photo.up?.(); } else if (!s.told) s.told = true;
            }
        },
        dispose() {
            for (const s of [...shots.values()]) drop(s);
            for (const it of [square, pinMap, pinMaterial, ...keysMaps.values()]) it.dispose();
        },
    };
}
