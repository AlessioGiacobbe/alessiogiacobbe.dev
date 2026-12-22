// The Game Boys' link cable, for Handheld's scene: it drops in from above the view and dangles; one plug (`a`) goes into the
// front console's link port, then the other (`b`) comes down and goes into a neighbour's (the guest), and a make-believe
// transfer starts (its screen on the front LCD is LinkScreen.js; the guest's, a small canvas here). Handheld says where
// everything is each frame (`update`), and moves the consoles by what comes back (`turn`, `come`).
// Each plug is in the 'sky' (held above the view), 'free' (hanging), in 'hand' or in a 'port'; the cable between them is a
// rope (verlet), as long as it needs to be: it pays out as a plug's taken further, unseen.

// where the port is on each model (its mouth's middle, in the model's frame) and the side it's on: 1 right, -1 left
export const PORTS = { dmg: { at: [1.41, -0.1, -1.331], side: 1 }, gbc: { at: [-1.21, -0.01, -0.978], side: -1 } };
export const LINK = { hello: 1500, send: 5000, done: 2800, cut: 1800 };   // the transfer's steps (ms), and "unplugged"
const N = 26, SEND = 3, ROUND = 12, STEP = 1 / 120;   // the rope's points; the tube's rings between two of them, and sides; a step (s)
const BODY = 0.5, SLEEVE = 0.17, LOOSE = 1.7;   // a plug's length, its sleeve's (the cable's straight in there); the rope's between the console and a hanging plug
const CATCH = 1.1, SNAP = 0.3, TUG = 0.4;   // how near a port draws a plug in, takes it; how far a pull takes it out (units)

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));

export function makeCable(THREE, { motion, dragZ, onIn }) {
    const V = (...v) => new THREE.Vector3(...v);
    const group = new THREE.Group();
    group.visible = false;

    // the plugs: a grey body, ridges to grip it by, the metal end, the sleeve the cable comes out of. Along +x, from the
    // cable's end (the origin) to the tip; y its thickness, z its width
    const rubber = new THREE.MeshStandardMaterial({ color: '#33363d', roughness: 0.6 });
    const shell = new THREE.MeshPhysicalMaterial({ color: '#7d8088', roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: '#c3c6cd', metalness: 1, roughness: 0.35 });
    const w = 0.19, h = 0.11, r = 0.05;
    const outline = new THREE.Shape().moveTo(-w + r, -h).lineTo(w - r, -h).quadraticCurveTo(w, -h, w, -h + r).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h)
        .lineTo(-w + r, h).quadraticCurveTo(-w, h, -w, h - r).lineTo(-w, -h + r).quadraticCurveTo(-w, -h, -w + r, -h);
    const bodyG = new THREE.ExtrudeGeometry(outline, { depth: BODY - 0.04, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 3, curveSegments: 5 }).translate(0, 0, 0.02).rotateY(Math.PI / 2);
    const ridgeG = new THREE.BoxGeometry(0.025, 0.27, 0.26), tipG = new THREE.BoxGeometry(0.1, 0.11, 0.28).translate(BODY + 0.04, 0, 0);
    const sleeveG = new THREE.CylinderGeometry(0.075, 0.045, 0.16, 12).rotateZ(-Math.PI / 2).translate(-0.06, 0, 0);
    const plug = () => {
        const g = new THREE.Group().add(new THREE.Mesh(bodyG, shell), new THREE.Mesh(tipG, metal), new THREE.Mesh(sleeveG, rubber));
        for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(ridgeG, rubber); m.position.x = 0.1 + i * 0.06; g.add(m); }
        group.add(g);
        return { g, mode: 'sky', near: 0, u: 0, out: true, size: 1, vel: V() };
    };
    const a = plug(), b = plug(), ends = [a, b];

    // the tube round the rope: its points smoothed (Catmull-Rom), a ring at each, turned as little as can be from the last
    const RINGS = (N - 1) * SEND + 1, tube = new THREE.BufferGeometry(), index = [];
    const at = new THREE.BufferAttribute(new Float32Array(RINGS * ROUND * 3), 3), normal = new THREE.BufferAttribute(new Float32Array(RINGS * ROUND * 3), 3);
    for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < ROUND; j++) {
        const p = i * ROUND + j, q = i * ROUND + ((j + 1) % ROUND);
        index.push(p, q, p + ROUND, q, q + ROUND, p + ROUND);
    }
    tube.setAttribute('position', at).setAttribute('normal', normal).setIndex(index);
    const rope = new THREE.Mesh(tube, rubber);
    rope.frustumCulled = false;
    group.add(rope);
    const p = Array.from({ length: N }, () => V()), prev = Array.from({ length: N }, () => V());
    const c = V(), d = V(), t = V(), n = V(1, 0, 0), s = V(), x = V(), y = V(), z = V(), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const skin = () => {
        for (let i = 0; i < RINGS; i++) {
            const k = Math.min(N - 2, Math.floor(i / SEND)), u = i / SEND - k;
            const [p0, p1, p2, p3] = [p[Math.max(0, k - 1)], p[k], p[k + 1], p[Math.min(N - 1, k + 2)]];
            for (const e of ['x', 'y', 'z']) {
                const A = 2 * p1[e], B = p2[e] - p0[e], C = 2 * p0[e] - 5 * p1[e] + 4 * p2[e] - p3[e], D = 3 * p1[e] - p0[e] - 3 * p2[e] + p3[e];
                c[e] = (A + B * u + C * u * u + D * u * u * u) / 2;
                t[e] = B + 2 * C * u + 3 * D * u * u;
            }
            t.normalize();
            n.addScaledVector(t, -n.dot(t));
            if (n.lengthSq() < 1e-6) n.set(0.3, 0.2, 1).addScaledVector(t, -(0.3 * t.x + 0.2 * t.y + t.z));
            s.crossVectors(t, n.normalize());
            // (as thick as the plug it's at: the guest's is smaller, further away)
            const w = i / (RINGS - 1), thick = 0.042 * (a.size + (b.size - a.size) * w * w * (3 - 2 * w));
            for (let j = 0; j < ROUND; j++) {
                const o = (j / ROUND) * Math.PI * 2;
                d.copy(n).multiplyScalar(Math.cos(o)).addScaledVector(s, Math.sin(o));
                normal.setXYZ(i * ROUND + j, d.x, d.y, d.z);
                at.setXYZ(i * ROUND + j, c.x + d.x * thick, c.y + d.y * thick, c.z + d.z * thick);
            }
        }
        at.needsUpdate = normal.needsUpdate = true;
    };

    // the guest's own LCD: 40x36, in its model's colours (dark, light), a few frames a second
    const lcd = Object.assign(document.createElement('canvas'), { width: 40, height: 36 }), g = lcd.getContext('2d');
    const map = new THREE.CanvasTexture(lcd);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = THREE.NearestFilter;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
    let drawn = '';
    const show = (guest, state, u) => {
        const mesh = guest?.screen, on = mesh && ['hello', 'send', 'done'].includes(state);
        if (!on) { pane.removeFromParent(); drawn = ''; return; }
        if (pane.parent !== mesh) {
            const box = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox);
            box.getCenter(pane.position).y += 0.004;
            pane.scale.set(box.max.x - box.min.x, 1, box.max.z - box.min.z);
            mesh.add(pane);
        }
        const beat = Math.floor(u * LINK[state] / 160), key = `${guest.name}${state}${motion ? beat : Math.floor(u * 6)}`;
        if (key === drawn) return;
        drawn = key;
        const [dark, mid, light] = guest.name === 'dmg' ? ['#0c1c12', '#85a564', '#c5dc8d'] : ['#0f2a2e', '#ff5a5f', '#f2fbf8'];
        g.fillStyle = light;
        g.fillRect(0, 0, 40, 36);
        g.fillStyle = dark;
        if (state === 'done') [[12, 17], [14, 19], [16, 21], [18, 19], [20, 17], [22, 15], [24, 13], [26, 11]].forEach(([i, j]) => g.fillRect(i, j, 3, 4));   // a tick
        else {
            // an arrow coming down into a tray; the bar fills
            const dy = motion ? beat % 4 : 0;
            if (state === 'send' || beat % 2) { g.fillRect(18, 5 + dy, 4, 6); for (let i = 0; i < 4; i++) g.fillRect(16 + i, 11 + dy + i, 8 - 2 * i, 1); }
            g.fillRect(11, 15, 2, 6); g.fillRect(27, 15, 2, 6); g.fillRect(11, 20, 18, 2);
            g.fillRect(6, 26, 28, 5);
            g.fillStyle = light;
            g.fillRect(7, 27, 26, 3);
            g.fillStyle = mid;
            if (state === 'send') g.fillRect(7, 27, Math.round(26 * u), 3);
        }
        map.needsUpdate = true;
    };

    const anchor = V(), off = V(), aim = V(), from = V(), goal = V(), hang = V();
    let out = false, drop = 0, dropVel = 0, called = -Infinity, len = 2, owed = 0, speed = 0;
    let linked = 0, finished = false, cutAt = -Infinity, over = null;
    const flip = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI);
    // a plug's turn, its tip along `to`, its flat side to you
    const turned = to => {
        x.copy(to).normalize();
        y.set(0, 0, 1).addScaledVector(x, -x.z);
        if (y.lengthSq() < 1e-4) y.set(0, 1, 0);
        return q.setFromRotationMatrix(m.makeBasis(x, y.normalize(), z.crossVectors(x, y)));
    };
    const ease = Math.exp(-(motion ? 1.8 : 25) * STEP);
    const both = () => a.mode === 'port' && b.mode === 'port' && a.u === 1 && b.u === 1;

    const cable = {
        group, a, b, held: null, state: null, moving: false, turn: 0, come: 0,
        get out() { return out; },
        // a touch in the empty part on the port's side (no pointer hovers there)
        call(now) { called = now + 4000; },
        // it lets go of everything and goes back up
        release() {
            cable.held = null;
            called = -Infinity;
            if (linked && !finished) cutAt = performance.now();
            if (b.mode !== 'sky') { off.copy(p[N - 1]).sub(anchor); b.mode = 'sky'; }
            a.mode = 'free';
            linked = 0;
            finished = false;
        },
        // the plug at a point of the view (`px`: a world point to pixels, in place), within reach of a pointer or a finger
        under(X, Y, px, touch) {
            if (!out) return null;
            return ends.find(e => {
                if (e.mode === 'sky') return false;
                const [back, o, tip] = [0, BODY / 2, BODY].map(v => px(c.set(v, 0, 0).applyMatrix4(e.g.matrixWorld)));
                const r = Math.max(touch ? 36 : 24, Math.hypot(tip.x - back.x, tip.y - back.y) * 0.7);
                return Math.hypot(o.x - X, o.y - Y) < r;
            }) ?? null;
        },
        grab(e, id, ray) {
            cable.held = e;
            e.id = id;
            from.copy(ray);
            e.vel.set(0, 0, 0);
            if (e.mode !== 'port') { e.mode = 'hand'; e.out = true; }
        },
        drop() {
            const e = cable.held;
            cable.held = null;
            if (e.mode !== 'hand') return;
            if (e.near > 0.35 && e.out) { e.mode = 'port'; e.u = 0; return; }
            e.mode = 'free';
            // it goes on the way it was thrown
            const end = e === a ? 0 : N - 1;
            if (motion) prev[end].copy(p[end]).addScaledVector(e.vel.clampLength(0, 12), -STEP);
            // (with nothing plugged it swings back where it dangled; the other plug still in the front port, it hangs from it)
            if (finished || (e === a ? b.mode !== 'sky' : a.mode !== 'port')) cable.release();
        },
        // `ok`: a Game Boy is in front, open, at rest; `summon`: the pointer's beside it, on its port's side; `ray`: where it is on the
        // drag plane; `view`: the plane's x (where it dangles), top, bottom, half; `eye` the camera's place; `front`,
        // `guest`: the consoles (their model's name and matrix, size, box: middle, w, h, z its front; the guest's screen and LED)
        update(now, dt, { ok, summon, ray, view, eye, front, guest }) {
            if (summon && ok) called = Math.max(called, now);
            const idle = b.mode === 'sky' && !cable.held;
            const want = ok && (!idle || now - called < 150);
            if (!ok && out && (!idle || called > 0)) cable.release();
            if (!out && !want) { cable.moving = false; cable.turn = cable.come = 0; return report(now); }
            const length = (view.top - view.bottom) * 0.3;
            hang.set(view.x, view.top + 0.3, dragZ);
            if (!out) {
                out = group.visible = true;
                drop = motion ? 0 : 1;
                dropVel = 0;
                len = length;
                off.set(0, 0, 0);
                a.mode = 'free';
                b.mode = 'sky';
                // (it comes down swinging a little)
                for (let i = 0; i < N; i++) {
                    const u = 1 - i / (N - 1);
                    prev[i].copy(p[i].copy(hang).setY(hang.y + (1 - drop) * (length + 1) - u * length));
                    if (motion) prev[i].x -= u * 0.012;
                }
            }
            if (motion) { dropVel += ((want ? 1 : 0) - drop) * 45 * dt - dropVel * 9 * dt; drop += dropVel * dt; } else drop = want ? 1 : 0;
            off.multiplyScalar(motion ? Math.exp(-5 * dt) : 0);
            anchor.copy(hang).setY(hang.y + (1 - drop) * (length + 1));
            if (!want && drop < 0.03 && off.length() < 0.3) { out = group.visible = false; show(null); return report(now); }

            // the ports as they are this frame: the mouth's middle, the way out of it, a plug's turn in it
            const port = k => {
                if (!k) return null;
                const { at: o, side } = PORTS[k.name], pos = V(...o).applyMatrix4(k.matrix), dir = V(side, 0, 0).transformDirection(k.matrix);
                const quat = new THREE.Quaternion().setFromRotationMatrix(m.extractRotation(k.matrix));
                if (side > 0) quat.multiply(flip);
                // (where it's seen on the drag plane)
                const seen = V().subVectors(pos, eye);
                return { pos, dir, quat, size: k.size, seen: seen.multiplyScalar((dragZ - eye.z) / seen.z).add(eye) };
            };
            const ports = [port(front), port(guest)];
            if (ray) aim.copy(ray);

            ends.forEach((e, i) => {
                const to = ports[i], end = i ? N - 1 : 0, held = cable.held === e;
                e.near = 0;
                if (e.mode === 'port' && !to) return cable.release();
                // pulled, it comes out
                if (held && e.mode === 'port' && aim.distanceTo(from) > TUG) {
                    e.mode = 'hand';
                    e.out = false;
                    onIn?.(i, to.pos, false);
                    if (linked && !finished) cutAt = now;
                    linked = 0;
                }
                if (e.mode === 'hand') {
                    const far = to ? aim.distanceTo(to.seen) : Infinity;
                    if (far > CATCH * 0.8) e.out = true;   // (just pulled out, it isn't drawn straight back in)
                    e.near = e.out ? clamp(1 - far / CATCH) : 0;
                    if (e.out && far < SNAP) { cable.held = null; e.mode = 'port'; e.u = 0; }
                }
                const size = to && (e.mode === 'port' || e.near) ? 1 + (to.size - 1) * (e.mode === 'port' ? 1 : e.near) : 1;
                e.size = (e.size ?? 1) + (size - (e.size ?? 1)) * Math.min(1, dt * 14);
                if (e.mode === 'port') {
                    const was = e.u;
                    e.u = motion ? clamp(e.u + dt / 0.14) : 1;
                    goal.copy(to.pos).addScaledVector(to.dir, (BODY + 0.35 * (1 - e.u * e.u)) * e.size);
                    // (its last stretch along the port's axis; from the hand it's eased there)
                    const k = e.u === 1 ? 1 : 1 - Math.exp(-42 * dt);
                    p[end].lerp(goal, k);
                    e.g.quaternion.slerp(to.quat, k);
                    if (was < 1 && e.u === 1) { finished = false; onIn?.(i, to.pos, true); if (!i && b.mode === 'sky') b.mode = 'free'; }
                } else if (e.mode === 'hand') {
                    goal.copy(aim).addScaledVector(x.set(1, 0, 0).applyQuaternion(e.g.quaternion), (-BODY / 2) * e.size);
                    if (e.near) goal.lerp(c.copy(to.pos).addScaledVector(to.dir, (BODY + 0.35) * e.size), e.near * e.near);
                    d.copy(p[end]);
                    p[end].lerp(goal, Math.min(1, dt * 28));
                    e.vel.lerp(d.subVectors(p[end], d).divideScalar(Math.max(dt, 0.001)), Math.min(1, dt * 20));
                } else if (e.mode === 'sky') p[end].copy(anchor).add(off);
                if (e.mode === 'hand' || e.mode === 'port') prev[end].copy(p[end]);
            });

            // its length: hanging, or what's between the plugs and some slack (more to come round from a port facing away)
            const apart = p[0].distanceTo(p[N - 1]), taut = b.mode === 'sky' ? length : LOOSE;
            const reach = a.mode === 'free' || b.mode === 'free' ? taut : both() ? apart * 1.25 + 0.12 + (d.subVectors(p[0], p[N - 1]).dot(ports[1].dir) < 0 ? 0.9 : 0) : Math.max(taut, apart * 1.12);
            len += (reach - len) * Math.min(1, dt * 7);
            const seg = len / (N - 1);
            // (in steps of the same length: with the frames' own, uneven, a cable at rest trembled)
            for (owed = Math.min(0.05, owed + dt); owed >= STEP; owed -= STEP) {
                speed = 0;
                for (let i = 0; i < N; i++) {
                    const e = i === 0 ? a : i === N - 1 ? b : null;
                    if (e && e.mode !== 'free') continue;
                    c.copy(p[i]).sub(prev[i]).multiplyScalar(ease).clampLength(0, 0.4);
                    prev[i].copy(p[i]);
                    p[i].add(c);
                    p[i].y -= 16 * STEP * STEP;
                    if (!both()) p[i].z += (dragZ - 0.3 - p[i].z) * STEP * 2;
                }
                // (out of a port it goes on straight, through the plug's sleeve: `lead` points of it)
                const lead = ends.map(e => (e.mode === 'port' ? Math.min(6, Math.ceil((SLEEVE * e.size) / seg)) : e.mode === 'free' ? -1 : 0));
                const pinned = i => i <= lead[0] || N - 1 - i <= lead[1];
                ends.forEach((e, i) => { for (let k = 1; k <= lead[i]; k++) p[i ? N - 1 - k : k].copy(p[i ? N - 1 : 0]).addScaledVector(ports[i].dir, seg * k); });
                // each point as far from the next as the cable's length says, and no nearer than `stiff` to the ones after: it bends,
                // it doesn't fold (a hanging plug is heavier than the cable)
                for (let it = 0; it < 24; it++) for (const [by, stiff] of [[2, 1.9], [4, 3.2], [1, 0]]) for (let i = 0; i < N - by; i++) {
                    const j = i + by, wa = pinned(i) ? 0 : i === 0 ? 0.3 : 1, wb = pinned(j) ? 0 : j === N - 1 ? 0.3 : 1;
                    d.subVectors(p[j], p[i]);
                    const l = d.length() || 1;
                    if (!(wa + wb) || (stiff && l > stiff * seg)) continue;
                    d.multiplyScalar((1 - (stiff || 1) * seg / l) / (wa + wb));
                    p[i].addScaledVector(d, wa);
                    p[j].addScaledVector(d, -wb);
                }
                // it lies in front of the consoles, not through them; and a hanging plug stays in the view
                for (const k of [front, guest]) for (let i = 2; k && i < N - 2; i++) {
                    if (pinned(i)) continue;
                    if (Math.abs(p[i].x - k.x) < k.w / 2 && Math.abs(p[i].y - k.y) < k.h / 2 && p[i].z < k.z) p[i].z += (k.z - p[i].z) * 0.3;
                }
                for (const [e, i] of [[a, 0], [b, N - 1]]) if (e.mode === 'free') {
                    p[i].x = Math.max(-view.half + 0.3, Math.min(view.half - 0.3, p[i].x));
                    speed = Math.max(speed, p[i].distanceTo(prev[i]) / STEP);
                }
            }
            ends.forEach((e, i) => {
                if (e.mode !== 'port') {
                    const end = i ? N - 1 : 0, in2 = i ? N - 3 : 2;
                    turned(d.subVectors(p[end], p[in2]));
                    if (e.near) q.slerp(ports[i].quat, clamp(e.near * 1.6));
                    e.g.quaternion.slerp(q, Math.min(1, dt * 18));
                }
                e.g.position.copy(p[i ? N - 1 : 0]);
                e.g.scale.setScalar(e.size);
                e.g.updateMatrixWorld(true);
            });
            skin();

            // the transfer: from both plugs in to its end, by the clock (a hidden tab's goes on)
            if (both() && !linked && !finished) linked = now;
            if (linked && now - linked > LINK.hello + LINK.send + LINK.done) { finished = true; linked = 0; }
            report(now, guest);
            // how far the front console turns its port to you, and the guest comes in
            cable.turn = a.mode === 'port' ? (view.tight ? 0.4 : 0.2) : want ? 0.6 : 0;
            cable.come = a.mode !== 'port' && b.mode !== 'port' ? 0 : b.mode === 'port' || cable.held === b ? 1 : finished ? 0 : view.tight ? 1 : 0.7;
            // (off its rest: a swing, a hand, the consoles moving it; hanging nearly still it isn't)
            cable.moving = !!cable.held || speed > 0.12 || Math.abs(dropVel) > 0.02 || Math.abs((want ? 1 : 0) - drop) > 0.01 || ends.some(e => e.mode === 'port' && e.u < 1);
        },
        // is any of it over one of these (rectangles, pixels from the bottom left)? `px`: to pixels, from the top left
        covers(rects, px, height) {
            if (!out) return false;
            return [...p, ...ends.map(e => V(BODY, 0, 0).applyMatrix4(e.g.matrixWorld))].some(v => {
                const o = px(c.copy(v));   // (`px` works on the vector it's given)
                return rects.some(r => o.x > r[0] - 24 && o.x < r[2] + 24 && height - o.y > r[1] - 24 && height - o.y < r[3] + 24);
            });
        },
        dispose() {
            for (const it of [bodyG, ridgeG, tipG, sleeveG, tube, pane.geometry, pane.material, map, rubber, shell, metal]) it.dispose();
        },
    };
    // what the page shows: 'wait' (one plug in), 'hello', 'send', 'done', 'cut' (pulled out half way), or nothing
    const report = (now, guest) => {
        const t = now - linked;
        cable.state = linked ? (t < LINK.hello ? 'hello' : t < LINK.hello + LINK.send ? 'send' : 'done')
            : now - cutAt < LINK.cut ? 'cut' : out && a.mode === 'port' && a.u === 1 && b.mode !== 'port' && !finished ? 'wait' : null;
        const start = { send: LINK.hello, done: LINK.hello + LINK.send }[cable.state] ?? 0;
        show(guest, cable.state, linked ? (t - start) / LINK[cable.state] : 0);
        // (its LED, on with its screen)
        const led = pane.parent ? guest?.led : null;
        if (led !== over) { over?.color.set('#3b1512'); led?.color.set('#ff3a24'); over = led; }
    };
    return cable;
}
