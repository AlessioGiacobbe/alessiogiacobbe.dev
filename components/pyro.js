// The fireworks in the packs (/fireworks). Each pack has its DNA: the pattern its shell bursts in, the colours its stars burn
// with, what they leave behind them and how they end. Three packs make one show, all together from the start: the three
// fanning out at once, then a stream of their shells over each other, with fans and mines from the ground, a finale that
// gets thicker and thicker, three shells that each carry all three (the first in the middle, the last outside: the
// composition) and a curtain of gold over everything to close.
// The sky is additive points (a bright core and a glow, streaked along their way) over everything; `light` is how much,
// and of what colour, light the bursts are throwing on the table right now (the page tints the scene with it).

// colours as burning metal salts give them (0-1)
export const COLORS = {
    red: [1, 0.16, 0.1], orange: [1, 0.42, 0.08], gold: [1, 0.66, 0.26], yellow: [1, 0.88, 0.3], green: [0.3, 1, 0.32],
    teal: [0.25, 0.95, 0.85], blue: [0.3, 0.45, 1], purple: [0.72, 0.32, 1], pink: [1, 0.34, 0.68], white: [0.95, 0.95, 1],
};

// pattern: sphere (default), ring, palm, heart, bouquet (a handful of small ones), saturn (a sphere in a ring)
// colors: its stars' colours; change: the colour they turn halfway; pistil: a small burst inside; second: a second break
// trail: glitter, silver (sparks falling off) or willow (long golden drapes); end: crackle, crossette (each star splits in
// four) or strobe (the stars blink); fish: the stars wriggle; size: how big; flash: how bright the burst's flash is.
// The colours come from each label's own (measured), the rest from its name
export const DNA = {
    'air-travel': { pattern: 'ring', colors: ['blue', 'yellow'], pistil: 'red' },
    'atomic': { colors: ['green'], change: 'orange', trail: 'willow', size: 1.25 },
    'beast-crackers': { colors: ['green', 'white'], end: 'crackle' },
    'big-apple-bomb': { colors: ['red'], pistil: 'green', size: 1.1 },
    'black-bat': { colors: ['orange', 'yellow'], end: 'crossette' },
    'cherry': { pattern: 'bouquet', colors: ['red'], pistil: 'teal' },
    'double-voice': { colors: ['blue'], second: ['white', 'red'] },
    'eagle-rocket': { pattern: 'palm', colors: ['green', 'white'], trail: 'glitter' },
    'hot-giraffe': { colors: ['red', 'white'], end: 'strobe' },
    'kwong-man-loong': { colors: ['gold'], trail: 'willow', size: 1.2 },
    'mad-dog': { colors: ['yellow', 'red'], fish: true },
    'magical-shots': { colors: ['red', 'yellow'], change: 'blue' },
    'phoenix-rocket': { colors: ['orange', 'gold'], trail: 'glitter' },
    'poha': { pattern: 'heart', colors: ['pink', 'red'], pistil: 'yellow' },
    'super-charged': { colors: ['blue', 'purple'], trail: 'silver', end: 'crackle' },
    'super-flash': { colors: ['white'], end: 'strobe', second: ['red', 'blue'], flash: 1.6 },
    'thunder-bomb': { colors: ['blue'], second: ['gold'], end: 'crackle', flash: 1.6 },
    'wong-kwong-hing': { pattern: 'saturn', colors: ['orange'], ring: 'blue' },
};

// the show's last shells: gold willows hanging over the whole sky
const GOLD = { colors: ['gold'], trail: 'willow', size: 1.35 };

const rand = (a, b) => a + Math.random() * (b - a);
const CAP = 9000;          // particles at most (the sky stays light on a phone); the sparks they shed stop at EMBERS
const EMBERS = 6500;
const TAPPED = 1500;
const DOTS = 80000;        // points drawn at most (a particle and its trail)
const TAIL = 12;           // frames of a star's trail (where it was: the eye keeps a bright spark's path a moment)
const DRAG = 2.6;          // a star's air resistance (1/s): it slows down to a stop about where its shell's radius is

export function createSky(THREE, scene, { motion = true } = {}) {
    // the points: position, colour and brightness, size (CSS px)
    const pos = new Float32Array(DOTS * 3), tint = new Float32Array(DOTS * 4), size = new Float32Array(DOTS);
    const geometry = new THREE.BufferGeometry();
    geometry.setDrawRange(0, 0);   // nothing drawn until there's something
    for (const [name, array, n] of [['position', pos, 3], ['tint', tint, 4], ['size', size, 1]])
        geometry.setAttribute(name, new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
        uniforms: { ratio: { value: 1 } },
        vertexShader: `
            attribute vec4 tint;
            attribute float size;
            uniform float ratio;
            varying vec4 vTint;
            void main() {
                vTint = tint;
                gl_PointSize = size * ratio;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        // a white-hot core in a coloured glow, added onto what's below (alpha too, a little: dense bursts cover the table)
        fragmentShader: `
            varying vec4 vTint;
            void main() {
                vec2 c = gl_PointCoord * 2.0 - 1.0;
                float d = dot(c, c);
                if (d > 1.0) discard;
                float core = exp(-d * 14.0), glow = exp(-d * 3.5) * 0.55;
                gl_FragColor = vec4((vTint.rgb * (core + glow) + core * 0.65) * vTint.a, (core + glow) * vTint.a * 0.4);
            }`,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
        depthTest: false, depthWrite: false, transparent: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 10;
    scene.add(points);

    // a burst's flash: a big soft disc of light, gone in a moment
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.08, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.12)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const disc = new THREE.CanvasTexture(canvas);
    const plane = new THREE.PlaneGeometry(1, 1);
    const flashes = Array.from({ length: 12 }, () => {
        const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: disc, transparent: true, depthTest: false, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false }));
        mesh.renderOrder = 9;
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, at: -Infinity };
    });

    let W = 1, H = 1, S = 1, R = 200, time = 0, end = null, drawn = 0;
    // quality, 1 down to 0.45: fewer stars and sparks while the frames come slower than about 50 a second
    let q = 1, slow = 1 / 60;
    const parts = [], events = [], lights = [];
    const light = { r: 0, g: 0, b: 0, x: 0, y: 0 };
    const later = (delay, fn) => events.push({ at: time + delay, fn });
    // a tap's shell and its stars get in even when the sky is full (TAPPED more)
    const add = p => { if (parts.length < (p.tapped ? CAP + TAPPED : CAP)) parts.push(p); };

    // a star: it flies out, slows down, falls a little, burns out (or crackles, splits, blinks...)
    const star = (x, y, vx, vy, color, dna, z = 0, scale = 1) => add({
        kind: 'star', x, y, vx, vy, z, age: 0, phase: Math.random() * 6.28, tapped: dna.tapped,
        life: rand(1.25, 1.7) * (dna.trail === 'willow' ? 1.6 : 1) * Math.sqrt(scale),
        size: 15 * Math.max(0.8, S) * (1 + 0.3 * z), c: COLORS[color], c2: dna.change && COLORS[dna.change], hist: [],
        drag: dna.trail === 'willow' ? DRAG * 0.75 : DRAG, grav: 60 * S * (dna.trail === 'willow' ? 0.6 : 1),
        trail: dna.trail, end: dna.end, fish: dna.fish, split: dna.end === 'crossette' ? 0.45 : 0, acc: 0,
    });
    const ember = (p, color, life, spread, drag, grav) => parts.length < EMBERS && add({
        kind: 'ember', x: p.x, y: p.y, vx: p.vx * 0.12 + rand(-spread, spread), vy: p.vy * 0.12 + rand(-spread, spread),
        age: 0, life, size: 6 * Math.max(0.8, S), c: color, drag, grav, z: 0,
    });
    const crackle = p => {
        for (let i = 0; i < 6; i++) later(rand(0, 0.2), () => {
            const a = Math.random() * 6.28, v = rand(50, 140) * S;
            add({ kind: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(0.06, 0.18),
                size: 7 * Math.max(0.8, S), c: [1, 0.92, 0.7], drag: 6, grav: 0, z: 0 });
        });
    };
    const flash = (x, y, r, color, strength = 1) => {
        const f = flashes.reduce((a, b) => (a.at < b.at ? a : b));
        Object.assign(f, { at: time, x, y, r: r * 1.3, color, strength });
        lights.push({ at: time, x, y, color, strength });
    };

    // the shells' patterns: where each star is sent (in 3D, seen from the front: a sphere is denser at its rim)
    const sphere = (x, y, r, colors, dna, n = Math.round(120 * q * Math.sqrt(r / R))) => {
        const tilt = Math.random() * 6.28, turn = Math.random() * 6.28;
        for (let i = 0; i < n; i++) {
            const u = 1 - (2 * (i + 0.5)) / n, s = Math.sqrt(1 - u * u), a = i * 2.39996 + turn;
            const dx = s * Math.cos(a), dy0 = s * Math.sin(a), dy = dy0 * Math.cos(tilt) - u * Math.sin(tilt), dz = dy0 * Math.sin(tilt) + u * Math.cos(tilt);
            const v = r * DRAG * rand(0.94, 1.04);
            star(x, y, dx * v, dy * v, colors[i % colors.length], dna, dz, r / R);
        }
    };
    const ring = (x, y, r, colors, dna, n = 44) => {
        const tilt = rand(0.4, 1.1), turn = Math.random() * 6.28, c = Math.cos(turn), s = Math.sin(turn);
        for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.28, dx = Math.cos(a), dy = Math.sin(a) * Math.cos(tilt), v = r * DRAG * rand(0.97, 1.03);
            star(x, y, (dx * c - dy * s) * v, (dx * s + dy * c) * v, colors[i % colors.length], dna, Math.sin(a) * Math.sin(tilt), r / R);
        }
    };
    const palm = (x, y, r, colors, dna) => {
        const n = 8, turn = Math.random() * 6.28;
        for (let i = 0; i < n; i++) {
            const a = turn + (i / n) * 6.28 + rand(-0.15, 0.15), v = r * DRAG * 1.1;
            add({ kind: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + r * 0.6, z: 0.3, age: 0, phase: 0, life: rand(1.7, 2.1), hist: [], tapped: dna.tapped,
                size: 22 * Math.max(0.8, S), c: COLORS[colors[i % colors.length]], drag: DRAG * 0.9, grav: 170 * S, trail: 'palm', acc: 0 });
        }
    };
    const heart = (x, y, r, colors, dna, n = 56) => {
        const turn = rand(-0.25, 0.25), c = Math.cos(turn), s = Math.sin(turn);
        for (let i = 0; i < n; i++) {
            const t = (i / n) * 6.28;
            const hx = 16 * Math.sin(t) ** 3 / 17, hy = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17;
            const v = r * DRAG;
            star(x, y, (hx * c - hy * s) * v, (hx * s + hy * c) * v, colors[i % colors.length], dna, 0, r / R);
        }
    };

    // a shell bursts: its flash, its pattern, its pistil, its second break
    const burst = (x, y, dna, scale = 1) => {
        if (dna.composite) {
            const [a, b, c] = dna.composite;
            flash(x, y, R * 1.3 * scale, COLORS.white, 1.6);
            burst(x, y, { ...a, pattern: 'sphere', second: null, size: 0.4, quiet: true }, scale);
            burst(x, y, { ...b, pattern: b.pattern === 'bouquet' || b.pattern === 'palm' ? 'sphere' : b.pattern, second: null, pistil: null, size: 0.75, quiet: true }, scale);
            burst(x, y, { ...c, pattern: c.pattern === 'bouquet' ? 'sphere' : c.pattern, second: null, pistil: null, size: 1.2, quiet: true }, scale);
            return;
        }
        const r = R * (dna.size ?? 1) * scale, colors = dna.colors;
        if (!dna.quiet) flash(x, y, r, COLORS[colors[0]], dna.flash ?? 1);
        const pattern = dna.pattern ?? 'sphere';
        if (pattern === 'bouquet') {
            for (let i = 0; i < 5; i++) later(rand(0, 0.4), () => {
                const bx = x + rand(-0.6, 0.6) * r, by = y + rand(-0.4, 0.5) * r;
                flash(bx, by, r * 0.4, COLORS[colors[0]], 0.5);
                sphere(bx, by, r * 0.36, colors, dna, 28);
                if (dna.pistil) sphere(bx, by, r * 0.12, [dna.pistil], {}, 8);
            });
            return;
        }
        if (pattern === 'ring') ring(x, y, r, colors, dna);
        else if (pattern === 'palm') palm(x, y, r, colors, dna);
        else if (pattern === 'heart') heart(x, y, r * 0.9, colors, dna);
        else sphere(x, y, r, colors, dna);
        if (pattern === 'saturn') ring(x, y, r * 1.25, [dna.ring], { ...dna, end: null }, 50);
        if (dna.pistil) sphere(x, y, r * 0.36, [dna.pistil], {}, 30);
        if (dna.second) later(0.45, () => {
            flash(x, y, r * 0.8, COLORS[dna.second[0]], 0.8);
            sphere(x, y, r * 0.75, dna.second, { ...dna, change: null }, 80);
        });
    };

    // a shell goes up from the bottom of the window (from x0: its trail of sparks behind it) and bursts at its top, at (x, y);
    // g: how hard it's thrown (the harder, the quicker it's there)
    const launch = (x, y, dna, scale = 1, x0 = x + rand(-0.05, 0.05) * W, g = 700 * S) => {
        const y0 = -H / 2 - 10;
        const vy = Math.sqrt(2 * g * (y - y0)), t = vy / g;
        add({ kind: 'shell', x: x0, y: y0, vx: (x - x0) / t, vy, age: 0, life: t + 1, size: 10 * Math.max(0.8, S), c: COLORS.gold, hist: [],
            drag: 0, grav: g, z: 0, trail: 'shell', acc: 0, dna, scale, tapped: dna.tapped });
    };
    // a mine: a fountain of stars thrown up from the ground at x, glittering, that burn out high in the sky
    const mine = (x, dna, n = 36) => {
        const y0 = -H / 2 - 10;
        flash(x, y0, R * 0.5, COLORS[dna.colors[0]], 0.6);
        for (let i = 0, m = Math.round(n * q); i < m; i++) {
            const a = Math.PI / 2 + rand(-0.45, 0.45), v = H * rand(1.1, 1.6);
            add({ kind: 'star', x: x + rand(-6, 6) * S, y: y0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, z: 0.2, age: 0, phase: Math.random() * 6.28,
                life: rand(1.4, 1.9), size: 13 * Math.max(0.8, S), c: COLORS[dna.colors[i % dna.colors.length]], hist: [],
                drag: 1.3, grav: 240 * S, trail: 'glitter', acc: 0 });
        }
    };

    const update = (dt, now) => {
        time = now;
        slow += (dt - slow) * Math.min(1, dt * 2);
        if (slow > 1 / 48) q = Math.max(0.45, q - dt * 0.4);
        else if (slow < 1 / 57) q = Math.min(1, q + dt * 0.1);
        for (let i = events.length - 1; i >= 0; i--) if (events[i].at <= time) events.splice(i, 1)[0].fn();
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i];
            p.age += dt;
            const done = p.kind === 'shell' ? p.vy <= 0 : p.age >= p.life;
            if (done) {
                if (p.kind === 'shell') burst(p.x, p.y, p.dna, p.scale);
                else if (p.end === 'crackle') crackle(p);
                parts[i] = parts[parts.length - 1];
                parts.pop();
                continue;
            }
            const f = Math.exp(-p.drag * dt);
            p.vx *= f;
            p.vy = p.vy * f - p.grav * dt;
            if (p.fish) {
                const v = Math.hypot(p.vx, p.vy) || 1, w = Math.sin(p.age * 16 + p.phase) * 900 * S * dt;
                p.vx -= (p.vy / v) * w;
                p.vy += (p.vx / v) * w;
            }
            if (p.hist) {
                p.hist.push(p.x, p.y);
                if (p.hist.length > TAIL * 2) p.hist.splice(0, 2);
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.split && p.age >= p.split * p.life) {
                p.split = 0;
                for (const a of [0.785, 2.356, 3.927, 5.498]) {
                    const c = Math.cos(a), s = Math.sin(a), v = 0.9;
                    add({ ...p, vx: (p.vx * c - p.vy * s) * v + rand(-20, 20) * S, vy: (p.vx * s + p.vy * c) * v, age: p.age, split: 0, end: null, hist: p.hist.slice() });
                }
                p.life = p.age;   // this one stops here
            }
            if (p.trail) {
                const t = p.trail, rate = t === 'willow' ? 18 : t === 'palm' ? 50 : t === 'shell' ? 60 : 24;
                p.acc += dt * rate * q;
                for (; p.acc >= 1; p.acc--) {
                    if (t === 'willow') ember(p, [1, 0.55, 0.18], rand(1, 1.8), 8 * S, 2, 22 * S);
                    else if (t === 'silver') ember(p, [0.85, 0.9, 1], rand(0.25, 0.6), 22 * S, 3, 40 * S);
                    else if (t === 'shell') ember(p, [1, 0.7, 0.35], rand(0.25, 0.5), 14 * S, 2.5, 30 * S);
                    else ember(p, [1, 0.72, 0.38], rand(0.3, 0.7), 22 * S, 3, 50 * S);
                }
            }
        }

        // what's drawn: each particle, and its trail behind it, fading and thinning. A crowded sky gets shorter, coarser
        // trails (the points run out otherwise, and the newest stars, a tap's too, would be the ones not drawn)
        let n = 0, trails = 0;
        for (const p of parts) if (p.hist) trails++;
        const room = DOTS - parts.length, fine = trails ? Math.max(1, Math.min(4, Math.floor(room / (trails * TAIL)))) : 4;
        const tail = trails ? Math.min(TAIL, Math.floor(room / (trails * fine))) : TAIL;
        const put = (x, y, r, g, b, a, s) => {
            if (n >= DOTS) return;
            pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = 0;
            tint[n * 4] = r; tint[n * 4 + 1] = g; tint[n * 4 + 2] = b; tint[n * 4 + 3] = a;
            size[n] = s;
            n++;
        };
        for (const p of parts) {
            const t = p.age / p.life;
            let a = 1, c = p.c;
            if (p.kind === 'star') {
                a = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
                if (t > 0.8) a *= 0.55 + 0.45 * Math.random();                         // it sputters out
                a *= 0.75 + 0.25 * p.z;                                                // the ones coming at you are brighter
                if (p.c2) { const k = Math.min(1, Math.max(0, (t - 0.45) / 0.1)); c = [0, 1, 2].map(j => p.c[j] + (p.c2[j] - p.c[j]) * k); }
                if (p.end === 'strobe' && t > 0.35) {
                    const on = (p.age * 13 + p.phase) % 1 < 0.35;
                    a *= on ? 1.2 : 0.06;
                    if (on) c = [1, 1, 1];
                }
            } else if (p.kind === 'ember') a = (1 - t) * (0.35 + 0.65 * Math.random());
            else if (p.kind === 'spark') a = 1 - t;
            const s = p.size * (p.kind === 'star' ? 1 - 0.3 * t : 1);
            put(p.x, p.y, c[0], c[1], c[2], a, s);
            const h = p.hist;
            if (!h) continue;
            let qx = p.x, qy = p.y;
            for (let j = h.length / 2 - 1, i = 1; j >= 0 && i <= tail; j--, i++) {
                const hx = h[j * 2], hy = h[j * 2 + 1], k = i / (TAIL + 1);
                const steps = Math.min(fine, Math.ceil(Math.hypot(hx - qx, hy - qy) / (s * 0.45)));
                for (let m = 1; m <= steps; m++) {
                    const f = m / steps;
                    put(qx + (hx - qx) * f, qy + (hy - qy) * f, c[0], c[1], c[2], a * (1 - k) * 0.5, s * (1 - 0.6 * k));
                }
                qx = hx;
                qy = hy;
            }
        }
        if (n || drawn) {
            geometry.setDrawRange(0, n);
            for (const name of ['position', 'tint', 'size']) {
                const attr = geometry.attributes[name];
                attr.clearUpdateRanges();
                attr.addUpdateRange(0, Math.max(1, n) * attr.itemSize);
                attr.needsUpdate = true;
            }
            drawn = n;
        }

        for (const f of flashes) {
            const age = time - f.at, k = motion ? Math.exp(-age * 12) * f.strength * 0.6 : 0;
            f.mesh.visible = k > 0.01;
            if (!f.mesh.visible) continue;
            f.mesh.position.set(f.x, f.y, 0);
            f.mesh.scale.setScalar(f.r * (1 + age * 1.5));
            f.mesh.material.color.setRGB(...f.color.map(v => 0.4 + 0.6 * v)).multiplyScalar(Math.min(1, k));
        }

        // the light on the table: each burst's flash (not with reduced motion) and then the glow of its stars as they burn,
        // smoothed (with many bursts at once it would flicker), round the brightest
        let best = 0, r = 0, gr = 0, b = 0, x = light.x, y = light.y;
        for (let i = lights.length - 1; i >= 0; i--) {
            const l = lights[i], age = time - l.at;
            if (age > 3) { lights.splice(i, 1); continue; }
            const k = l.strength * ((motion ? 0.55 * Math.exp(-age * 7) : 0) + 0.3 * Math.exp(-age * 1.1) * Math.min(1, age * 8));
            r += l.color[0] * k; gr += l.color[1] * k; b += l.color[2] * k;
            if (k > best) { best = k; x = l.x; y = l.y; }
        }
        const ease = 1 - Math.exp(-dt * 10);
        light.r += (r - light.r) * ease; light.g += (gr - light.g) * ease; light.b += (b - light.b) * ease;
        light.x += (x - light.x) * ease; light.y += (y - light.y) * ease;
        // the show is over once its last shells are up and the gold has hung a moment (what's left is just going out)
        if (end && !events.length && time > end.at) { const fn = end.fn; end = null; fn(); }
    };

    return {
        light,
        update,
        // how big things are: the window (CSS px) and a shell's radius
        resize(w, h, ratio) {
            W = w; H = h;
            S = Math.min(w, h) / 800;
            R = 0.3 * Math.min(w, h);
            material.uniforms.ratio.value = ratio;
        },
        busy: () => parts.length > 0 || events.length > 0 || flashes.some(f => f.mesh.visible) || lights.length > 0,
        // the flashes' shader made ahead (they're hidden until the first burst, which would stall on it)
        warm(renderer, camera) {
            for (const f of flashes) f.mesh.visible = true;
            renderer.compileAsync(scene, camera).catch(() => {});
            for (const f of flashes) f.mesh.visible = false;
        },
        // a tap during the show: a quick shell from right under it, bursting there
        shoot: (x, y, dna) => launch(x, y, { ...dna, tapped: true }, 0.9, x + rand(-0.03, 0.03) * W, 2600 * S),
        // the show; onEnd once it's over
        play(dnas, { onEnd }) {
            const fire = (at, k, x, y, scale, x0) => later(at, () => launch(x, y, dnas[k], scale, x0));
            // the three at once, fanning out from the middle
            dnas.forEach((dna, k) => fire(0.3, k, W * (k - 1) * 0.3, H * (k === 1 ? 0.26 : 0.16), 0.95, 0));
            // a stream of the three over each other, never the same one twice in a row
            for (let t = 1.4, i = 0; t < 9; t += rand(0.16, 0.36), i++) fire(t, i % 3, W * rand(-0.42, 0.42), H * rand(0.02, 0.34), rand(0.5, 1.05));
            // fans of five, each from one point on the ground (splayed: crooked arcs, all from below), and mines
            [2.6, 4.6, 6.6].forEach((at, j) => {
                const x0 = W * (j === 1 ? 0.2 : -0.2) + W * rand(-0.05, 0.05);
                for (let i = 0; i < 5; i++) fire(at + i * 0.09, j, x0 + W * (i - 2) * 0.1, H * (0.12 + 0.06 * (2 - Math.abs(i - 2))), 0.55, x0);
            });
            [3.6, 5.6, 7.8].forEach((at, j) => later(at, () => mine(W * rand(-0.3, 0.3), dnas[(j + 1) % 3])));
            // the finale: thicker and thicker, mines under it
            for (let t = 9.2, gap = 0.2, i = 0; t < 12.4; t += gap, gap = Math.max(0.07, gap * 0.94), i++)
                fire(t, i % 3, W * rand(-0.44, 0.44), H * rand(0.04, 0.36), rand(0.45, 0.85));
            [9.6, 10.4, 11.2, 11.8].forEach((at, j) => later(at, () => mine(W * (j % 2 ? 0.25 : -0.25) + W * rand(-0.08, 0.08), dnas[j % 3], 28)));
            // the composition, three times, and the gold over it all
            later(12.7, () => {
                launch(-W * 0.28, H * 0.12, { composite: dnas }, 0.9);
                launch(W * 0.28, H * 0.12, { composite: dnas }, 0.9);
            });
            later(13.1, () => launch(0, H * 0.22, { composite: dnas }, 1.25));
            for (let i = 0; i < 6; i++) later(13.9 + i * 0.08, () => launch(W * (-0.4 + i * 0.16), H * rand(0.26, 0.34), GOLD, 0.7));
            end = { at: time + 16.2, fn: onEnd };
        },
        // stop: what's in the sky burns out quickly, nothing more goes up
        stop() {
            events.length = 0;
            for (let i = parts.length - 1; i >= 0; i--) {
                const p = parts[i];
                if (p.kind !== 'shell') p.life = Math.min(p.life, p.age + 0.35);
                else { parts[i] = parts[parts.length - 1]; parts.pop(); }
            }
            end = null;
        },
        dispose() {
            scene.remove(points);
            geometry.dispose();
            material.dispose();
            disc.dispose();
            plane.dispose();
            for (const f of flashes) { scene.remove(f.mesh); f.mesh.material.dispose(); }
        },
    };
}
