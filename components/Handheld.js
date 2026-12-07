import { useEffect, useRef } from 'react';
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX, backdropValues } from './backdrop';
import * as glide from './glide';

// The handheld is a real model (public/ds.glb, exported from Blender by scripts/export_ds.py) in a three.js scene.
// On load it spins in shut, then the lid opens on its hinge; the hinge, the power switch or (shut) any click toggle it.
// The pointer near the switch turns that side out, so it can be slid. Start and Select are taken off the model.
// It floats: it bobs, and a press anywhere on it (or on the page, below) knocks it back a little on a spring.
// Its buttons work both ways: a click on one calls onButton(name, direction), and a `ds-press` window event
// ({ detail: { name, dir } }) moves one, so the page can show the press behind any action.
// The other console colours (`shells`, named by `shellNames`) are a ring. While `browsing` the lid shuts and it comes
// in as a carousel of small shut consoles, each labelled, moved by a drag, a swipe, the wheel or the d-pad
// (onCentre(i) reports the one in the middle); a tap on one picks it, onPickShell(i): the page's new `shellIndex`
// zooms back in and opens, and the others shrink away. Otherwise the next ones either side wait at the view's edges,
// shut; a tap on one asks for the carousel (onBrowse(i)), which starts there.
// `cards` are game cards, floating beside the console while `working` (the work view), always turned to the camera.
// Drag one over the console and let go, and it asks for it (onInsert(i)); `card` is the one inside. Swapping, the lid
// shuts, the console tips its back edge towards the card, the old one pops out and the new one clicks into Slot-1,
// then it sits back up and opens.
// The top screen shows the low-poly head at handheld resolution; both screens' DOM (bubble, menu) is placed in 3D
// by CSS3DRenderer, so it stays sharp, clickable and indexable.
const OPEN = -2.78;                 // lid angle when open; 0 is shut
const SPIN = 1.4;                   // seconds of the spinning entrance
const END = 1.15;                   // seconds from shut to open and lit; closing plays it backwards
const ON = 0.85;                    // point of that where the screens' content appears
const UI = 320;                     // the screens' DOM is laid out at 320x240 and zoomed to the screen's size
const SW = 1.684, SH = SW * 0.75;   // the 4:3 area used inside each screen recess (model units)
const PRESSABLE = ['dpad', 'btn_a', 'btn_b', 'btn_x', 'btn_y'];
const FAR = 2.2;                    // the row's spacing, in device widths, when only the front one shows
const BROWSE = 1.2, SMALL = 0.5;    // browsing: the spacing, and the consoles' size
const PEEK = 0.42, GAP = 0.1;       // the colours either side of the open one, shut: their size, the least gap (device widths)
// iOS Safari keeps fixed elements out of the strips under its bars; content scrolled under them shows. So there (`edge`,
// set by index.html) the scene is taller than the window and absolute, and the page is kept scrolled by LIFT (the
// user can't scroll it: overflow hidden). index.html's script and globals.css have the same 120px
const LIFT = 120;
// the canvases' sharpest: 2x (at least 1.5x: smooth edges on 1x screens too), but not over 6 million device pixels each (a big
// monitor at 2x would be 12 million, on two canvases)
const sharpest = () => Math.min(2, Math.max(1.5, window.devicePixelRatio), Math.max(1, Math.sqrt(6e6 / (innerWidth * innerHeight))));
// a game card at the model's scale (33 wide, 35 tall, 3.8 thick, in mm), and Slot-1 in the model's coordinates: the middle
// of its mouth in the base's back edge; a card goes in along +z, label down, contacts first, and stops with its end
// SEATED out of it (so it's seen to stop there, not to sink into the console)
const CARD_W = 1.04, CARD_H = 1.1, CARD_D = 0.11;
const SLOT = [0, 0.236, -1.204], SEATED = 0.07;
const CARD_Z = 0.7, DRAG_Z = 1.5, ROOM_Z = -0.7;    // the cards' depth at rest and held, and the room's (their shadows)
// on its front, the sticker almost all of it, in a recess (a raised rim around it, wider below, where an arrow points the
// way in); measured off a real card
const LABEL_W = 0.83, LABEL_H = 0.91, LABEL_Y = 0.038, RIM = 0.012;

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);
const easeBack = x => { const u = clamp(x) - 1; return 1 + 2.5 * u * u * u + 1.5 * u * u; };
const within = (x, max) => Math.max(-max, Math.min(max, x));

export function canvasTexture(THREE, w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

// a soft studio, only seen in reflections: a panorama of gradients and glows (no edges anywhere, so the coat never
// shows a hard line), bright above, a soft horizon, light from the floor. Equirect: u 0.5 is +x, 0.75 is +z (towards you)
export function studio(THREE) {
    const texture = canvasTexture(THREE, 512, 256, (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#ffffff');
        sky.addColorStop(0.5, '#98a1af');
        sky.addColorStop(1, '#dfe3e9');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        const glow = (u, v, r, a) => {
            const x = u * w, y = (1 - v) * h, grad = g.createRadialGradient(x, y, 0, x, y, r * w);
            grad.addColorStop(0, `rgba(255,255,255,${a})`);
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.fillRect(0, 0, w, h);
        };
        glow(0.835, 0.69, 0.16, 1);     // key, high on the left in front
        glow(0.772, 0.6, 0.24, 0.55);   // fill above the camera
        glow(0.56, 0.53, 0.1, 0.6);     // the right side: an edge highlight
    });
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
}

// the shadows on the room: a blurred rounded rectangle (60% of the texture), stretched to the thing's size behind it
const halo = (g, w, h) => {
    g.filter = `blur(${w * 0.1}px)`;
    g.fillStyle = 'rgb(20,28,48)';
    g.beginPath();
    g.roundRect(w * 0.2, h * 0.2, w * 0.6, h * 0.6, w * 0.06);
    g.fill();
};

const blob = (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(8,16,40,0.55)');
    r.addColorStop(1, 'rgba(8,16,40,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
};

// a card's sticker, laid out like a real one: a white band on top with the console's name, the art (the
// company's logo, or its name, on its own background; a tab rises into the band), a round badge with the years, the
// role and the company's name in a pill beside it, a white band below with the card's code
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
function cardFace(THREE, { name, period, role, color, logoBg = '#eef0f2' }, fonts, logo) {
    const w = 512, h = Math.round((w * LABEL_H) / LABEL_W);
    // white, or dark on a light colour
    const light = hex => [1, 3, 5].reduce((sum, i, j) => sum + [0.2126, 0.7152, 0.0722][j] * (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2, 0) > 0.3;
    const on = hex => (light(hex) ? '#181818' : '#fff');
    return canvasTexture(THREE, w, h, g => {
        g.fillStyle = '#f6f6f3';
        g.fillRect(0, 0, w, h);
        g.textBaseline = 'middle';

        // the console: a light word, letter-spaced, and a heavy one (typed in the site's font, not the logo)
        g.fillStyle = '#1b1b1b';
        g.font = `600 ${Math.round(h * 0.05)}px ${fonts.body}`;
        g.letterSpacing = `${Math.round(w * 0.012)}px`;
        const first = 'NINTENDO', firstW = g.measureText(first).width;
        g.font = `900 ${Math.round(h * 0.1)}px ${fonts.body}`;
        g.letterSpacing = '0px';
        const second = 'DS', x = (w - firstW - w * 0.015 - g.measureText(second).width) / 2;
        g.fillText(second, x + firstW + w * 0.015, h * 0.088);
        g.font = `600 ${Math.round(h * 0.05)}px ${fonts.body}`;
        g.letterSpacing = `${Math.round(w * 0.012)}px`;
        g.fillText(first, x, h * 0.092);
        g.letterSpacing = '0px';

        // the art: its background, the title, light falling across both from below on the right, the edges a little darker
        const top = h * 0.18, tab = h * 0.16, bottom = h * 0.885;
        g.save();
        g.beginPath();
        g.moveTo(0, top);
        g.lineTo(w * 0.3, top);
        g.lineTo(w * 0.33, tab);
        g.lineTo(w * 0.67, tab);
        g.lineTo(w * 0.7, top);
        g.lineTo(w, top);
        g.lineTo(w, bottom);
        g.lineTo(0, bottom);
        g.closePath();
        g.fillStyle = logoBg;
        g.fill();
        g.clip();
        // the title: the logo, or the name as big as fits in two lines; under the same light, so a logo's own
        // background melts into the art
        const box = { x: w * 0.08, y: h * 0.23, w: w * 0.84, h: h * 0.37 };
        g.textAlign = 'center';
        if (logo) {
            const k = Math.min(box.w / logo.width, box.h / logo.height);
            g.drawImage(logo, box.x + (box.w - logo.width * k) / 2, box.y + (box.h - logo.height * k) / 2, logo.width * k, logo.height * k);
        } else {
            let size = box.h * 0.62, lines = [];
            for (; size > 24; size -= 4) {
                g.font = `900 ${size}px ${fonts.body}`;
                lines = [];
                for (const word of name.split(' ')) {
                    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
                    if (lines.length && g.measureText(joined).width <= box.w) lines[lines.length - 1] = joined;
                    else lines.push(word);
                }
                if (lines.length * size * 1.05 <= box.h && lines.every(l => g.measureText(l).width <= box.w)) break;
            }
            g.fillStyle = color;
            lines.forEach((line, i) => g.fillText(line, box.x + box.w / 2, box.y + box.h / 2 + (i - (lines.length - 1) / 2) * size * 1.05));
        }
        const beam = g.createRadialGradient(w * 0.75, h * 0.9, 0, w * 0.75, h * 0.9, w * 0.8);
        beam.addColorStop(0, 'rgb(255 255 255 / 0.25)');
        beam.addColorStop(1, 'rgb(255 255 255 / 0)');
        g.fillStyle = beam;
        g.fillRect(0, 0, w, h);
        const edge = g.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.75);
        edge.addColorStop(0, 'rgb(0 0 0 / 0)');
        edge.addColorStop(1, 'rgb(0 0 0 / 0.16)');
        g.fillStyle = edge;
        g.fillRect(0, 0, w, h);
        g.restore();

        // the badge: the years, on the company's colour, a white edge and a dotted ring
        const cx = w * 0.18, cy = h * 0.755, r = w * 0.105;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fillStyle = color;
        g.fill();
        g.lineWidth = w * 0.008;
        g.strokeStyle = '#fff';
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
        g.setLineDash([w * 0.006, w * 0.008]);
        g.lineWidth = w * 0.004;
        g.strokeStyle = on(color);
        g.globalAlpha = 0.6;
        g.stroke();
        g.globalAlpha = 1;
        g.setLineDash([]);
        const [from, to] = period.split(' - ');
        g.textAlign = 'center';
        g.fillStyle = on(color);
        g.font = `900 ${Math.round(w * 0.048)}px ${fonts.body}`;
        g.fillText(from, cx, cy - w * 0.025);
        g.fillText(to, cx, cy + w * 0.028, r * 1.5);

        // the role, and the name in a pill
        g.textAlign = 'left';
        g.fillStyle = light(logoBg) ? '#2b2f35' : '#fff';
        g.font = `800 ${Math.round(w * 0.042)}px ${fonts.body}`;
        g.fillText(role, w * 0.33, h * 0.74, w * 0.6);
        g.font = `900 ${Math.round(w * 0.034)}px ${fonts.body}`;
        const pillW = Math.min(g.measureText(name).width, w * 0.55) + w * 0.05, pillH = w * 0.062;
        g.beginPath();
        g.roundRect(w * 0.33, h * 0.815 - pillH / 2, pillW, pillH, pillH / 2);
        g.fillStyle = color;
        g.fill();
        g.lineWidth = w * 0.006;
        g.strokeStyle = '#fff';
        g.stroke();
        g.fillStyle = on(color);
        g.fillText(name, w * 0.355, h * 0.817, w * 0.55);

        // the code, as a real card's: maker, game, region
        g.textAlign = 'right';
        g.fillStyle = '#1b1b1b';
        g.font = `500 ${Math.round(w * 0.05)}px ${MONO}`;
        g.letterSpacing = `${Math.round(w * 0.008)}px`;
        g.fillText(`AGD-${(name.normalize('NFD').replace(/[^A-Za-z]/g, '') + 'XXXX').slice(0, 4).toUpperCase()}-ITA`, w * 0.94, h * 0.943);
        g.letterSpacing = '0px';
    });
}

// the back: moulded lettering (raised, lit from the top left) and a printed batch code; clear everywhere else
function cardBack(THREE, fonts) {
    const w = 512, h = Math.round((w * CARD_H) / CARD_W);
    return canvasTexture(THREE, w, h, g => {
        const raised = draw => {
            g.save();
            for (const [d, style] of [[1.5, 'rgb(0 0 0 / 0.55)'], [-1.5, 'rgb(255 255 255 / 0.32)']]) {
                g.setTransform(1, 0, 0, 1, d, d);
                g.fillStyle = g.strokeStyle = style;
                draw();
            }
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.globalCompositeOperation = 'destination-out';
            g.fillStyle = g.strokeStyle = '#000';
            draw();
            g.restore();
        };
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const ow = w * 0.57, oh = h * 0.17, oy = h * 0.255;
        g.lineWidth = w * 0.012;
        raised(() => {
            g.beginPath();
            g.roundRect((w - ow) / 2, oy - oh / 2, ow, oh, oh / 2);
            g.stroke();
        });
        g.font = `900 ${Math.round(h * 0.085)}px ${fonts.body}`;
        raised(() => g.fillText('giacobbe', w / 2, oy, ow * 0.8));
        g.font = `800 ${Math.round(h * 0.055)}px ${fonts.body}`;
        raised(() => g.fillText('AGD-005 MADE IN ITALY', w / 2, h * 0.44, w * 0.74));
        g.font = `500 ${Math.round(h * 0.05)}px ${MONO}`;
        g.letterSpacing = `${Math.round(w * 0.006)}px`;
        g.fillStyle = 'rgb(12 12 14 / 0.85)';
        g.fillText('AGXPN0J20', w / 2, h * 0.575);
    });
}

// a card's outline, or its sticker's: a rounded rectangle with the bottom left corner clipped (cx along, cy up); the
// card's also has a notch in its right side, near the bottom (the slot's latch)
function cardShape(THREE, w, h, r, cx, cy, notch = false, Kind = THREE.Shape) {
    const s = new Kind(), x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
    s.moveTo(x0 + cx, y0);
    s.lineTo(x1 - r, y0);
    s.quadraticCurveTo(x1, y0, x1, y0 + r);
    if (notch) {
        s.lineTo(x1, y0 + 0.03);
        s.lineTo(x1 - 0.015, y0 + 0.04);
        s.lineTo(x1 - 0.015, y0 + 0.115);
        s.lineTo(x1, y0 + 0.125);
    }
    s.lineTo(x1, y1 - r);
    s.quadraticCurveTo(x1, y1, x1 - r, y1);
    s.lineTo(x0 + r, y1);
    s.quadraticCurveTo(x0, y1, x0, y1 - r);
    s.lineTo(x0, y0 + cy);
    s.closePath();
    return s;
}

// the mesh built by scripts/make_head.py: textured front, flat-coloured back, per-vertex jaw weights
function buildHead(THREE, data, texture) {
    const part = ({ position, index, uv, color }, material) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
        if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        if (color) geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
        geometry.setIndex(index);
        return new THREE.Mesh(geometry, material);
    };
    const front = part(data.front, new THREE.MeshLambertMaterial({ map: texture, flatShading: true }));
    const back = part(data.back, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const rest = [data.front.position.slice(), data.back.position.slice()];
    const setJaw = open => [front, back].forEach((mesh, m) => {
        const pos = mesh.geometry.attributes.position;
        const weights = m ? data.back.jaw : data.front.jaw;
        for (let i = 0; i < pos.count; i++) pos.setY(i, rest[m][i * 3 + 1] - weights[i] * open);
        pos.needsUpdate = true;
    });
    return { head: new THREE.Group().add(front, back), setJaw };
}

export default function Handheld({ top, bottom, open, talking, shells, shellNames, shellIndex, working, browsing, cards: cardInfo, card, slots, backdrop, chatting, paused,
    onToggle, onButton, onPickShell, onBrowse, onCentre, onInsert, onReady, onFail }) {
    const mount = useRef(null);
    const labels = useRef(null);
    const live = useRef({});
    live.current = { open, talking, shells, shellIndex, working, browsing, chatting, cardInfo, card, slots, backdrop, paused, onToggle, onButton, onPickShell, onBrowse, onCentre, onInsert };

    useEffect(() => {
        const el = mount.current, topEl = top.current, bottomEl = bottom.current;
        const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const fine = motion && window.matchMedia('(pointer: fine)').matches;
        const edge = document.documentElement.classList.contains('edge');
        let disposed = false, raf, cleanup = () => {};

        (async () => {
            // the cards' labels are drawn on canvases, in the page's font (styles/fonts.css names it)
            const root = getComputedStyle(document.documentElement);
            const fonts = { body: root.getPropertyValue('--font-body').trim() || 'sans-serif' };
            const image = src => new Promise(resolve => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => resolve(null);
                img.src = src;
            });
            // everything downloads at once (the model is preloaded by _document.js), three.js included
            const [THREE, { CSS3DRenderer, CSS3DObject }, { GLTFLoader }, { MeshoptDecoder }, { mergeVertices, mergeGeometries }, data, logos, , glb, face] = await Promise.all([
                import('three'),
                import('three/examples/jsm/renderers/CSS3DRenderer.js'),
                import('three/examples/jsm/loaders/GLTFLoader.js'),
                import('three/examples/jsm/libs/meshopt_decoder.module.js'),   // the model is meshopt-compressed
                import('three/examples/jsm/utils/BufferGeometryUtils.js'),
                fetch('/head.json').then(r => r.json()),
                Promise.all(live.current.cardInfo.map(c => (c.logo ? image(c.logo) : null))),
                document.fonts.load(`900 40px ${fonts.body}`).catch(() => {}),
                fetch('/ds.glb').then(r => r.arrayBuffer()),
                new Promise((resolve, reject) => Object.assign(new Image(), { onload: e => resolve(e.target), onerror: reject, src: '/head.png' })),
            ]);
            const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb, '');
            if (disposed) return;
            const headTexture = new THREE.Texture(face);
            headTexture.needsUpdate = true;
            headTexture.colorSpace = THREE.SRGBColorSpace;
            headTexture.magFilter = headTexture.minFilter = THREE.NearestFilter;
            headTexture.generateMipmaps = false;

            // three layers sharing one camera: room and device (WebGL) < screens (DOM) < cards (WebGL).
            // The top one draws the device again as depth only, so a card can pass behind it or go into its slot
            const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            const css = new CSS3DRenderer();
            const pen = new THREE.WebGLRenderer({ antialias: true, alpha: true });
            for (const r of [gl, pen]) {
                r.toneMapping = THREE.NeutralToneMapping;
                r.autoClear = false;
                r.setPixelRatio(sharpest());
            }
            for (const node of [gl.domElement, css.domElement, pen.domElement]) {
                Object.assign(node.style, { position: 'absolute', inset: '0' });
                el.appendChild(node);
            }
            css.domElement.style.pointerEvents = 'none';
            pen.domElement.style.pointerEvents = 'none';
            pen.domElement.style.visibility = 'hidden';   // until something's on it
            gl.domElement.style.touchAction = 'none';   // a drag on the room moves a card, not the page
            const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

            // the room: a full-screen backdrop (backdrop.js), morphing into the next one when it changes
            const bgUniforms = Object.fromEntries([['uMix', 0], ['uFade', 0], ['uPixel', 4], ['uSize', new THREE.Vector2()], ['uPhase', new THREE.Vector4()],
                ['uAlphaA', 0], ['uAlphaB', 0], ['uPalA', []], ['uPalB', []], ['uLayA', []], ['uLayB', []]].map(([k, value]) => [k, { value }]));
            const side = (prefix, name, other) => {
                const { palette, layers, alpha } = backdropValues(name, other);
                bgUniforms[`uPal${prefix}`].value = palette.map(c => new THREE.Vector3(...c));
                bgUniforms[`uLay${prefix}`].value = layers.map(v => new THREE.Vector4(...v));
                bgUniforms[`uAlpha${prefix}`].value = alpha;
            };
            let bgFrom = live.current.backdrop, bgTo = bgFrom, bgMix = 0;
            const sides = () => { side('A', bgFrom, bgTo); side('B', bgTo, bgFrom); };
            sides();
            const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
                vertexShader: BACKDROP_VERTEX, fragmentShader: BACKDROP_FRAGMENT, uniforms: bgUniforms,
                transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
            }));
            bg.frustumCulled = false;
            const bgScene = new THREE.Scene().add(bg), bgCamera = new THREE.Camera();
            // drawn at its own coarse resolution (one texel per backdrop pixel), then stretched over the view unfiltered. On the
            // way to /fireworks (`cream`, glide.js) it turns into the table there (globals.css .fireworks: its cream, lighter
            // round the middle), behind the console going up, so the table's own cream takes over unseen
            const bgTarget = new THREE.WebGLRenderTarget(1, 1, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthBuffer: false });
            const blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
                vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
                fragmentShader: `
                    uniform sampler2D map;
                    uniform float cream;
                    varying vec2 vUv;
                    void main() {
                        vec2 d = (vUv - vec2(0.5, 0.54)) / vec2(0.6, 0.55);
                        vec3 table = mix(vec3(0.937, 0.902, 0.835), vec3(1.0), 0.65 * clamp(1.0 - length(d) / 0.75, 0.0, 1.0));
                        gl_FragColor = mix(texture2D(map, vUv), vec4(table, 1.0), cream);
                    }`,
                uniforms: { map: { value: bgTarget.texture }, cream: { value: 0 } }, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
            }));
            blit.frustumCulled = false;
            const blitScene = new THREE.Scene().add(blit);

            const scene = new THREE.Scene();
            const pmrem = new THREE.PMREMGenerator(gl);
            const env = pmrem.fromEquirectangular(studio(THREE)).texture;
            scene.environment = env;
            // a product shot: a warm lamp high on the left, close enough that its light falls off across the console (as in
            // a photo, not the even light of a render), a cool rim from behind on the right that draws the edges, and a
            // little light from the sky and the floor
            const sun = new THREE.DirectionalLight('#fff1df', 0.5);
            sun.position.set(-3, 5, 6);
            const lamp = new THREE.PointLight('#ffe9d2', 170, 0, 2);
            lamp.position.set(-6, 8, 10);
            const rim = new THREE.DirectionalLight('#d7e4ff', 1.1);
            rim.position.set(5, 3, -6);
            const sky = new THREE.HemisphereLight('#ffffff', '#8c8075', 0.35);
            scene.add(sun, lamp, rim, sky);

            // the source materials are Cycles diffuse/glossy mixes glTF can't carry: rebuilt here by name, one set per console.
            // Satin plastic under a soft clear coat, coloured by paint(); the consoles in the row are off (LED dark).
            // Ambient occlusion is baked into the model (scripts/export_ds.py): the creases (buttons in their holes, the hinge,
            // the seam round the lid) darken the way they do under real light. Its map holds the lid open in R and shut in G,
            // mixed by `aoOpen` (the lid's angle, 0 shut to 1 open; the row stays shut), and multiplies the final colour
            const deviceOpen = { value: 1 };
            const occlude = open => shader => {
                shader.uniforms.aoOpen = open;
                shader.fragmentShader = 'uniform float aoOpen;\n' + shader.fragmentShader.replace('#include <aomap_fragment>', '')
                    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tvec2 ao = texture2D(aoMap, vAoMapUv).rg;\n\tgl_FragColor.rgb *= mix(1.0, mix(ao.g, ao.r, aoOpen), aoMapIntensity);');
            };
            const dress = (root, on) => {
                const set = {
                    // a soft sheen at grazing angles: moulded toy plastic rather than a CG surface (coloured by paint(): a white
                    // one greyed a coloured shell's edges seen side on, like the back edge when it tips for a card)
                    Material: new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.4, sheen: 0.5, sheenRoughness: 0.7 }),
                    back: new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.3, envMapIntensity: 0.8 }),
                    button: new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.3 }),
                    button_text: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
                    screen: new THREE.MeshPhysicalMaterial({ color: '#060709', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02 }),
                    lights: new THREE.MeshBasicMaterial({ color: on ? '#46ff2e' : '#1f2a1f', toneMapped: false }),
                };
                const open = on ? deviceOpen : { value: 0 };
                for (const m of Object.values(set)) { m.aoMap = aoMap; m.onBeforeCompile = occlude(open); }
                root.traverse(o => { if (o.isMesh && set[o.material.name]) o.material = set[o.material.name]; });
                return set;
            };
            const paint = (set, { body, button, text }) => {
                set.Material.color.set(body);
                // the sheen in the shell's own hue at full brightness: about white on a black or white console, gold on a gold one
                const sheen = set.Material.sheenColor.set(body);
                sheen.multiplyScalar(1 / (Math.max(sheen.r, sheen.g, sheen.b) || 1));
                set.back.color.set(body);
                set.button.color.set(button);
                set.button_text.color.set(text);
            };
            const model = gltf.scene;
            // the export's normals give each corner the plain average of its faces, so a big face and a thin bevel weigh
            // the same and the light shows the face's triangle diagonal. Recomputed weighted by area: big faces stay even.
            // The occlusion map's UVs are left out of the merge (their seams would split the normals), and the normals are
            // carried back onto the model's own vertices: mergeVertices keeps the corners in order
            let aoMap = null;
            model.traverse(o => {
                if (!o.isMesh) return;
                aoMap ??= o.material.aoMap;
                const g = o.geometry, uv = g.getAttribute('uv');
                g.deleteAttribute('normal');
                g.deleteAttribute('uv');
                const merged = mergeVertices(g);
                merged.computeVertexNormals();
                const from = merged.getAttribute('normal').array, to = new Float32Array(g.getAttribute('position').count * 3);
                for (let i = 0; i < g.index.count; i++) to.set(from.subarray(merged.index.getX(i) * 3, merged.index.getX(i) * 3 + 3), g.index.getX(i) * 3);
                g.setAttribute('normal', new THREE.BufferAttribute(to, 3));
                g.setAttribute('uv', uv);
            });
            // the lid's barrel (the hinge's middle, between the base's knuckles) has its occlusion in three strips that another
            // part's overlaps (half of it took that part's shadows) and a band along it in a column one texel wide (it took
            // its neighbours'): grey patches and a wedge on a light shell. It takes none (a white texel); the lights shade it.
            // Its slot, in the middle, keeps its own
            const lidShell = model.getObjectByName('lid').children.find(o => o.isMesh && o.material.name === 'Material');
            {
                const uv = lidShell.geometry.getAttribute('uv'), at = lidShell.geometry.getAttribute('position');
                for (let i = 0; i < uv.count; i++) {
                    const u = uv.getX(i) * 512, v = (1 - uv.getY(i)) * 512;
                    const strips = (u > 348 && u < 395) || (u > 424 && u < 426);
                    if (strips && v > 214 && v < 365 && Math.hypot(at.getY(i), at.getZ(i)) < 0.18) uv.setXY(i, 0.3, 0.5);
                }
            }
            // where the hinge's knuckles and the lid's barrel meet flat faces at sharp edges, normals averaged across those
            // bled a dark wedge along them (on a light shell). There a corner only takes in the faces within 50° of its own
            // (still weighted by area), so the edges stay sharp; each face then has its own corners
            const crease = mesh => {
                const g = mesh.geometry.toNonIndexed(), at = g.getAttribute('position'), faces = at.count / 3, cos = Math.cos((50 * Math.PI) / 180);
                const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normals = [], units = [], sum = new THREE.Vector3();
                for (let f = 0; f < faces; f++) {
                    a.fromBufferAttribute(at, f * 3);
                    b.fromBufferAttribute(at, f * 3 + 1).sub(a);
                    c.fromBufferAttribute(at, f * 3 + 2).sub(a);
                    normals.push(new THREE.Vector3().crossVectors(b, c));   // its length is twice the face's area
                    units.push(normals[f].clone().normalize());
                }
                const key = i => `${Math.round(at.getX(i) * 1e4)},${Math.round(at.getY(i) * 1e4)},${Math.round(at.getZ(i) * 1e4)}`, corners = new Map();
                for (let i = 0; i < at.count; i++) corners.set(key(i), [...(corners.get(key(i)) ?? []), Math.floor(i / 3)]);
                const out = new Float32Array(at.count * 3);
                for (let i = 0; i < at.count; i++) {
                    const own = units[Math.floor(i / 3)];
                    sum.set(0, 0, 0);
                    for (const f of corners.get(key(i))) if (units[f].dot(own) >= cos) sum.add(normals[f]);
                    sum.normalize().toArray(out, i * 3);
                }
                g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
                mesh.geometry.dispose();
                mesh.geometry = g;
            };
            crease(model.getObjectByName('hinge').children.find(o => o.isMesh && o.material.name === 'Material'));
            crease(lidShell);
            // no Start or Select: the two buttons go, and so does their printing on the base (the labels beside them)
            for (const name of ['btn_start', 'btn_select']) model.getObjectByName(name).removeFromParent();
            for (const o of model.getObjectByName('base').children) {
                if (!o.isMesh || o.material.name !== 'button_text') continue;
                const g = o.geometry, at = g.getAttribute('position'), keep = [];
                for (let i = 0; i < g.index.count; i += 3) {
                    const [a, b, c] = [0, 1, 2].map(k => g.index.getX(i + k));
                    const x = (at.getX(a) + at.getX(b) + at.getX(c)) / 3, z = (at.getZ(a) + at.getZ(b) + at.getZ(c)) / 3;
                    if (!(x > 1.15 && x < 1.45 && z > 0.45 && z < 0.72)) keep.push(a, b, c);
                }
                g.setIndex(keep);
            }
            // the occlusion was baked with them there: their patch of texels is painted over, blended in from its edges,
            // in both channels (lid open, lid shut)
            if (aoMap?.image) {
                const ao = document.createElement('canvas'), [x0, y0, w, h] = [16, 457, 20, 22];
                ao.width = aoMap.image.width;
                ao.height = aoMap.image.height;
                const g = ao.getContext('2d', { willReadFrequently: true });
                g.drawImage(aoMap.image, 0, 0);
                const patch = g.getImageData(x0, y0, w, h), d = patch.data, at = (x, y, c) => d[(y * w + x) * 4 + c];
                for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (const c of [0, 1, 2]) {
                    const u = x / (w - 1), v = y / (h - 1);
                    d[(y * w + x) * 4 + c] = ((1 - u) * at(0, y, c) + u * at(w - 1, y, c) + (1 - v) * at(x, 0, c) + v * at(x, h - 1, c)) / 2;
                }
                g.putImageData(patch, x0, y0);
                aoMap.image = ao;
                aoMap.needsUpdate = true;
            }
            // the power switch, after a real one: a flat slider, rounded, nearly flush with the side, in the slot the base
            // has for it (around its origin: z -0.266 to 0.162, y ±0.045, 0.05 deep), resting at the front end with a small
            // raised arrow the way it slides (towards the hinge, -z). The same plastic as the shell, and the side's
            // occlusion (one texel beside the slot, in the clear; the old knob's was 14% darker)
            {
                const power = model.getObjectByName('power'), old = power.geometry;
                power.material = model.getObjectByName('base').children.find(o => o.isMesh && o.material.name === 'Material').material;
                // drawn in the slider's face (x along -z, y up), pushed out along +x
                const round = (x0, y0, x1, y1, r) => new THREE.Shape().moveTo(x0 + r, y0)
                    .lineTo(x1 - r, y0).quadraticCurveTo(x1, y0, x1, y0 + r).lineTo(x1, y1 - r).quadraticCurveTo(x1, y1, x1 - r, y1)
                    .lineTo(x0 + r, y1).quadraticCurveTo(x0, y1, x0, y1 - r).lineTo(x0, y0 + r).quadraticCurveTo(x0, y0, x0 + r, y0);
                const body = new THREE.ExtrudeGeometry(round(-0.152, -0.034, 0.149, 0.034, 0.018),
                    { depth: 0.04, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3, curveSegments: 4 }).translate(0, 0, -0.014);
                const arrow = new THREE.ExtrudeGeometry(new THREE.Shape().moveTo(-0.04, 0.02).lineTo(0.045, 0).lineTo(-0.04, -0.02).lineTo(-0.04, 0.02),
                    { depth: 0.002, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 }).translate(0, 0, 0.032);
                const knob = mergeGeometries([body, arrow]).rotateY(Math.PI / 2);
                knob.deleteAttribute('normal');
                const uvs = knob.getAttribute('uv');
                for (let i = 0; i < uvs.count; i++) uvs.setXY(i, 0.642, 0.39);
                power.geometry = mergeVertices(knob);
                power.geometry.computeVertexNormals();
                [old, body, arrow, knob].forEach(g => g.dispose());
            }
            // copies made before the screens are attached: the row of consoles, and the depth-only one for the top layer
            const twinModels = live.current.shells.map(() => model.clone(true));
            const ghost = model.clone(true);
            const materials = dress(model, true);
            const node = name => model.getObjectByName(name);
            const lid = node('lid'), hinge = node('hinge'), power = node('power'), dpad = node('dpad');
            const pressable = PRESSABLE.map(node);
            [...pressable, power].forEach(o => { o.userData.rest = o.position.clone(); o.userData.press = 0; o.userData.at = -Infinity; });

            // modelled lying on a table: stand it up so the bottom screen faces the camera
            model.rotation.x = Math.PI / 2;
            const device = new THREE.Group().add(model);
            scene.add(device);

            // it floats: a knock at a point (world) pushes it back there, and it springs back (`kick`, settled in the tick)
            const kick = { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), w: new THREE.Vector3() };
            const local = new THREE.Vector3();
            const bump = (point, k = 1) => {
                if (!motion) return;
                device.worldToLocal(local.copy(point));
                kick.w.x -= local.y * 0.5 * k;
                kick.w.y += local.x * 0.3 * k;
                kick.v.z -= 0.6 * k;
            };
            // a press: the button sinks, the d-pad tips towards the arm, the power switch slides and springs back. A touch on
            // the screens knocks it where it was touched (`tapped`): the button the page then presses for it only sinks
            let tapped = -Infinity;
            const press = (o, dir) => {
                o.userData.press = 1;
                o.userData.at = performance.now();
                o.userData.dir = dir;
                // (a slide doesn't knock the console about)
                if (o !== power && performance.now() - tapped > 400) bump(o.getWorldPosition(local));
            };
            // browsing (the console shut), the d-pad moves the carousel (the page picks the one in the middle on A)
            const onPress = e => {
                const { name, dir } = e.detail;
                if (live.current.browsing) {
                    if (name === 'dpad') browseGoal = Math.round(browseGoal) + (dir === 'left' || dir === 'up' ? -1 : 1);
                    return;
                }
                const o = node(name);
                if (o) press(o, dir);
            };
            window.addEventListener('ds-press', onPress);

            // screens: the bottom faces +y in its node, the top faces -y (its lid is modelled shut), both with up away from the hinge
            // CSS3DRenderer takes world units for CSS pixels: with the model's (a few across) the screens' transforms ran
            // through a perspective term near zero and a scale of 0.003, and Chrome, at the edge of its precision, left the
            // bottom screen out of some frames with the console turned (it blinked). They're drawn in a world CSS_SCALE times
            // bigger (the same picture): the screens copied from the model, and a camera as far again
            const cssScene = new THREE.Scene(), cssCamera = new THREE.PerspectiveCamera(), CSS_SCALE = 1000;
            const cssUp = new THREE.Matrix4().makeScale(CSS_SCALE, CSS_SCALE, CSS_SCALE);
            const screens = [['screen_bottom', bottomEl, -1], ['screen_top', topEl, 1]].map(([name, element, side]) => {
                const mesh = node(name);
                mesh.geometry.computeBoundingBox();
                const centre = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
                const anchor = new THREE.Group();
                anchor.position.copy(centre);
                anchor.position.y -= side * 0.003;
                anchor.rotation.x = side * Math.PI / 2;
                mesh.add(anchor);
                // the element's place on the model (a marker), and the element in the CSS scene (placed from the marker)
                const mark = new THREE.Object3D(), obj = new CSS3DObject(element);
                anchor.add(mark);
                obj.matrixAutoUpdate = obj.matrixWorldAutoUpdate = false;
                cssScene.add(obj);
                return { anchor, mark, obj, element };
            });
            const [bottomScreen, topScreen] = screens;

            // top screen: the head at 256x192, under the bubble. Its pixels stay sharp but each one's edge is blended over one
            // screen pixel ("sharp bilinear"): sampled nearest, the grid's rows and lines a texel wide came and went as the
            // console floats, and flickered with it turned sideways (its scale uneven across the screen)
            const rt = new THREE.WebGLRenderTarget(256, 192, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
            const topGlass = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: rt.texture, color: 0x000000, toneMapped: false }));
            topGlass.material.onBeforeCompile = shader => {
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, sharp( vMapUv ) )'))
                    .replace('void main() {', `vec2 sharp(vec2 uv) {
                        vec2 size = vec2(256.0, 192.0), px = uv * size, seam = floor(px + 0.5);
                        return (seam + clamp((px - seam) / fwidth(px), -0.5, 0.5)) / size;
                    }
                    void main() {`);
            };
            topGlass.position.z = -0.001;
            topScreen.anchor.add(topGlass);
            const topScene = new THREE.Scene();
            topScene.background = canvasTexture(THREE, 256, 192, (g, w, h) => {
                // the same striped grid as the bottom screen (.ds-grid)
                g.fillStyle = '#fdfdfd';
                g.fillRect(0, 0, w, h);
                g.fillStyle = '#f1f2f4';
                for (let y = 1; y < h; y += 2) g.fillRect(0, y, w, 1);
                g.fillStyle = '#e3e5e8';
                for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 1, h);
                for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 1);
            });
            topScene.background.magFilter = THREE.NearestFilter;
            topScene.add(new THREE.AmbientLight(0xffffff, 1.35));
            const topSun = new THREE.DirectionalLight(0xffffff, 2.3);
            topSun.position.set(-1.2, 1.4, 2);
            topScene.add(topSun);
            const topCam = new THREE.PerspectiveCamera(28, 4 / 3, 0.1, 50);
            topCam.position.z = 10;
            const { head, setJaw } = buildHead(THREE, data, headTexture);
            const pivot = new THREE.Group().add(head);
            pivot.scale.setScalar(1.2);
            const headShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
                new THREE.MeshBasicMaterial({ map: canvasTexture(THREE, 64, 64, blob), transparent: true, depthWrite: false }));
            headShadow.position.set(0, -0.78, -1);
            headShadow.scale.set(2.6, 0.4, 1);
            // the head and its shadow, moved and scaled together: in the chat they step aside (see the tick)
            const rig = new THREE.Group().add(pivot, headShadow);
            topScene.add(rig);

            const haloTexture = canvasTexture(THREE, 128, 128, halo);
            const square = new THREE.PlaneGeometry(1, 1);
            const makeShadow = into => into.add(new THREE.Mesh(square,
                new THREE.MeshBasicMaterial({ map: haloTexture, transparent: true, depthWrite: false, toneMapped: false }))).children.at(-1);
            const shadow = makeShadow(scene);

            // the row of consoles, one per colour: the front one is `device`, with the screens; the others are off
            const twins = twinModels.map((twin, i) => {
                paint(dress(twin, false), live.current.shells[i]);
                twin.rotation.x = Math.PI / 2;
                const group = new THREE.Group().add(twin);
                scene.add(group);
                return { group, twin, shadow: makeShadow(scene), lift: 0 };
            });

            const corner = new THREE.Vector3(), area = [0, 0, 0, 0];
            // a box's extent on the view (w x h pixels from the bottom left) into r: [x0, y0, x1, y1], or x0 > x1 when empty
            const onView = (b, r, w, h) => {
                r[0] = r[1] = Infinity; r[2] = r[3] = -Infinity;
                for (let i = 0; i < 8 && !b.isEmpty(); i++) {
                    corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
                    const x = ((corner.x + 1) / 2) * w, y = ((corner.y + 1) / 2) * h;
                    r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y);
                }
                return r;
            };

            // where the model's centre is, shut and open, so it can stay in the middle of the view either way
            const box = new THREE.Box3();
            lid.rotation.x = OPEN;
            box.setFromObject(model);
            const openCentre = box.getCenter(new THREE.Vector3()), openHeight = box.max.y - box.min.y, width = box.max.x - box.min.x;
            lid.rotation.x = 0;
            box.setFromObject(model);
            const shutCentre = box.getCenter(new THREE.Vector3()), shutHeight = box.max.y - box.min.y;

            // the top layer: the device as depth only, and the cards
            const penScene = new THREE.Scene();
            const penPmrem = new THREE.PMREMGenerator(pen);
            penScene.environment = penPmrem.fromEquirectangular(studio(THREE)).texture;
            penPmrem.dispose();
            penScene.add(sun.clone(), lamp.clone(), rim.clone(), sky.clone());
            // the cards are drawn on the room's canvas, after the occlusion, and move up to this layer only while over a lit
            // screen (the DOM, which only the top canvas can cover); so the top canvas is mostly left alone
            const cardScene = new THREE.Scene();
            cardScene.environment = env;
            cardScene.add(sun.clone(), lamp.clone(), rim.clone(), sky.clone());
            const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
            ghost.traverse(o => { if (o.isMesh) { o.material = depthOnly; o.renderOrder = -1; } });
            ghost.rotation.x = Math.PI / 2;
            const ghostDevice = new THREE.Group().add(ghost), ghostLid = ghost.getObjectByName('lid');
            penScene.add(ghostDevice);

            // the cards: dark plastic, bevelled, a corner clipped and a notch in one side; on the front the sticker drawn by
            // cardFace in its recess, and the arrow; on the back the lettering (cardBack) and the contacts along the bottom
            // edge (they go in first), 17, ribs between them
            const bevel = 0.016, card3d = (shape, depth, b = bevel) => {
                const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * b, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 3, curveSegments: 6 });
                return g.translate(0, 0, -(depth - 2 * b) / 2);
            };
            // the shell (body, rim, ribs) is one geometry, and so are the pins: a few draw calls a card, not forty
            const frame = cardShape(THREE, CARD_W - 2 * RIM, CARD_H - 2 * RIM, 0.028, 0.068, 0.092, true);
            frame.holes.push(new THREE.Path(cardShape(THREE, LABEL_W + 2 * RIM, LABEL_H + 2 * RIM, 0.026, 0.05, 0.068).getPoints(6).map(p => p.setY(p.y + LABEL_Y))));
            const arrow = new THREE.Shape([new THREE.Vector2(-0.028, 0.014), new THREE.Vector2(0.028, 0.014), new THREE.Vector2(0, -0.014)]);
            const PINS = 17, WINDOW_W = CARD_W * 0.86, WINDOW_H = 0.22, WINDOW_Y = -CARD_H / 2 + 0.15, pitch = WINDOW_W / PINS;
            const shellGeometry = mergeGeometries([
                card3d(cardShape(THREE, CARD_W, CARD_H, 0.035, 0.075, 0.1, true), CARD_D),
                card3d(frame, 0.016, 0.004).translate(0, 0, CARD_D / 2 + 0.004),
                ...[...Array(PINS - 1)].map((_, r) => new THREE.BoxGeometry(0.012, WINDOW_H, 0.01).toNonIndexed().translate((r - (PINS - 2) / 2) * pitch, WINDOW_Y, -CARD_D / 2 - 0.004)),
            ]);
            const labelGeometry = new THREE.ShapeGeometry(cardShape(THREE, LABEL_W, LABEL_H, 0.02, 0.04, 0.056), 6);
            const uv = labelGeometry.attributes.uv;  // the shape's own coordinates: mapped onto the sticker
            for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / LABEL_W + 0.5, uv.getY(i) / LABEL_H + 0.5);
            const pinsGeometry = mergeGeometries([...Array(PINS)].map((_, p) => new THREE.PlaneGeometry(pitch * 0.64, WINDOW_H * 0.86).translate((p - (PINS - 1) / 2) * pitch, 0, 0.001)));
            const windowGeometry = new THREE.PlaneGeometry(WINDOW_W, WINDOW_H);
            const backGeometry = new THREE.PlaneGeometry(CARD_W, CARD_H);
            const arrowGeometry = new THREE.ShapeGeometry(arrow).translate(0, -CARD_H / 2 + 0.085, CARD_D / 2 + 0.014);   // sunk into the rim
            // the shell's plastic has a fine grain, like a real card's: a noise tile as bump and roughness
            const grain = canvasTexture(THREE, 128, 128, (g, w, h) => {
                const pixels = g.createImageData(w, h);
                for (let i = 0; i < pixels.data.length; i += 4) {
                    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 96 + Math.random() * 64;
                    pixels.data[i + 3] = 255;
                }
                g.putImageData(pixels, 0, 0);
            });
            grain.colorSpace = THREE.NoColorSpace;
            grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
            grain.repeat.set(14, 14);
            const plastic = new THREE.MeshPhysicalMaterial({ color: '#34373d', roughness: 0.65, roughnessMap: grain, bumpMap: grain, bumpScale: 0.15, clearcoat: 0.2, clearcoatRoughness: 0.55 });
            const gold = new THREE.MeshStandardMaterial({ color: '#d9b25a', metalness: 1, roughness: 0.3 });
            const recess = new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.8 });
            const lettering = new THREE.MeshStandardMaterial({ map: cardBack(THREE, fonts), transparent: true, depthWrite: false, roughness: 0.65 });
            let drawn = live.current.cardInfo;
            const cards = drawn.map((info, i) => {
                const map = cardFace(THREE, info, fonts, logos[i]);
                map.anisotropy = pen.capabilities.getMaxAnisotropy();
                const group = new THREE.Group().add(new THREE.Mesh(shellGeometry, plastic));
                const label = new THREE.Mesh(labelGeometry, new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.3 }));
                label.position.set(0, LABEL_Y, CARD_D / 2 + 0.002);
                const contacts = new THREE.Mesh(windowGeometry, recess);
                contacts.position.set(0, WINDOW_Y, -CARD_D / 2 - 0.002);
                contacts.rotation.y = Math.PI;
                contacts.add(new THREE.Mesh(pinsGeometry, gold));
                const back = new THREE.Mesh(backGeometry, lettering);
                back.position.z = -CARD_D / 2 - 0.0015;
                back.rotation.y = Math.PI;
                group.add(label, contacts, back, new THREE.Mesh(arrowGeometry, recess));
                cardScene.add(group);
                return {
                    i, group, label, shadow: makeShadow(cardScene), state: 'home', u: 0, face: 1, lift: 0, roll: 0,
                    pos: new THREE.Vector3(0, -20, CARD_Z), vel: new THREE.Vector3(), home: new THREE.Vector3(), away: new THREE.Vector3(), offset: new THREE.Vector3(),
                };
            });

            // the two screens' DOM, adopted into the 3D layer and handed back on cleanup
            const homes = [topEl.parentNode, bottomEl.parentNode];
            bottomEl.style.userSelect = 'text';
            for (const element of [topEl, bottomEl]) {
                Object.assign(element.style, { opacity: '0', transition: 'opacity 100ms var(--ease)' });
                element.inert = true;
            }

            // where the cards rest: in two columns beside the open console, or (no room, phones) a hand of cards peeking
            // up from the bottom edge. Sized to the view at their depth; away (other views), out past the view's corner nearest
            // each (its side, for one level with the centre), where they come in from
            let cardScale = 1, edgeW = 10, edgeH = 10, placed = false, hand = false;
            const layout = () => {
                // half the window at the cards' depth (on iOS the canvas runs on under the bars: only the window counts)
                const half = Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z - CARD_Z);
                edgeW = half * camera.aspect;
                edgeH = (half * viewSeen) / viewH;
                const n = cards.length, rows = Math.ceil(n / 2), room = edgeW - width / 2 - 0.15;
                cardScale = Math.min(1, room / (CARD_W * 1.35), (edgeH * 2) / (rows * CARD_H * 1.35));
                hand = cardScale < 0.65;
                if (!hand) {
                    cards.forEach((c, i) => {
                        const col = i % 2 ? 1 : -1, row = Math.floor(i / 2);
                        c.home.set(col * (width / 2 + 0.15 + room / 2), ((rows - 1) / 2 - row) * CARD_H * cardScale * 1.35, CARD_Z);
                        c.roll = ((i % 3) - 1) * 0.07;
                    });
                } else {
                    // overlapping, each one a card's thickness and more in front of the last, so tilting as they come up
                    // they don't go through each other; moved along the line of sight, so they're seen where they'd be at CARD_Z
                    cardScale = Math.min(0.85, (edgeW * 2) / (n * CARD_W * 0.85));
                    const eye = camera.position;
                    cards.forEach((c, i) => {
                        const t = n > 1 ? i / (n - 1) - 0.5 : 0, z = CARD_Z + i * 0.2, r = (eye.z - z) / (eye.z - CARD_Z);
                        const x = t * Math.min(edgeW * 1.4, n * CARD_W * cardScale * 0.8), y = -edgeH + CARD_H * cardScale * 0.12 - Math.abs(t) * 0.2;
                        c.home.set(x * r, eye.y + (y - eye.y) * r, z);
                        c.roll = -t * 0.35;
                    });
                }
                cards.forEach(c => c.away.set(c.home.x + Math.sign(c.home.x) * edgeW * 1.5, c.home.y + Math.sign(c.home.y) * edgeH * 1.5, c.home.z));
                if (!placed) cards.forEach(c => c.pos.copy(c.away));
                placed = true;
            };

            // viewW x viewH: the canvas; the window is the part of it `lift` px down, `viewSeen` px tall (all of it but on iOS)
            let viewW = 1, viewH = 1, viewSeen = 1, lift = 0, unitPx = 1, beside = 1, besideRoom = false, eyeY = 0, strip = 1;
            const resize = () => {
                if (edge) {
                    scrollTo(0, LIFT);
                    lift = scrollY;
                }
                const w = (viewW = el.clientWidth), h = (viewH = el.clientHeight), seen = (viewSeen = edge ? innerHeight : h);
                // px per model unit: the open device fits the height, the screen fits the width, and a narrow view still
                // shows most of the device (phones crop its sides)
                const k = (unitPx = Math.min((seen * 0.92) / openHeight, (w * 0.96) / SW, w / (width * 0.9)));
                // the camera sees the whole canvas at k px per unit (at the device's depth), lowered or raised so the device
                // sits in the window's middle. Not a view offset: CSS3DRenderer stretches the screens by one that isn't uniform
                camera.aspect = w / h;
                camera.position.set(0, (eyeY = (lift + seen / 2 - h / 2) / k), h / (2 * k * Math.tan((camera.fov * Math.PI) / 360)));
                camera.updateProjectionMatrix();
                // /fireworks: the camera goes down this far (the window's height and more), so the console leaves at the top
                strip = (1.3 * seen) / k;
                // the next colours either side: at the view's edges, cut off by them (half of each showing at most, clear
                // of the device); none without room for a good part of them (phones)
                const D = width * k, peekW = PEEK * D, showing = Math.min(0.5 * peekW, w / 2 - D / 2 - GAP * D);
                beside = (w / 2 + peekW / 2 - showing) / D;
                besideRoom = showing > Math.max(40, 0.25 * peekW);
                for (const r of [gl, css, pen]) r.setSize(w, h);
                // the backdrop's pixels: about 240 rows to the view, whatever its size
                const rows = 240, cols = Math.round((rows * w) / h);
                bgTarget.setSize(cols, rows);
                bgUniforms.uSize.value.set(cols, rows);
                bgUniforms.uPixel.value = 1;
                // each screen element takes its on-screen pixel size so text rasterises 1:1, and zooms its 320x240 layout to fit
                const L = Math.round(k * SW);
                for (const { mark, element } of screens) {
                    Object.assign(element.style, { width: `${L}px`, height: `${L * 0.75}px` });
                    Object.assign(element.firstElementChild.style, { width: `${UI}px`, height: `${UI * 0.75}px`, zoom: L / UI });
                    mark.scale.setScalar(SW / L);
                }
                layout();
            };
            const observer = new ResizeObserver(resize);
            observer.observe(el);
            if (edge) window.addEventListener('resize', resize);
            resize();

            // the pointer, for picking what's under it
            const raycaster = new THREE.Raycaster();
            const ndc = new THREE.Vector2();
            const pointer = { inside: false };

            // cards in hand: `grab` is the one being dragged; `near` how close it is to the console (1: over it)
            const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -DRAG_Z);
            const at = new THREE.Vector3(), goal = new THREE.Vector3(), tmp = new THREE.Vector3();
            let grab = null, hovered = null, near = 0, swallow = false, cursor = '';
            let wanted = live.current.card, lastCard = wanted, slotted = -1;
            // browsing: a drag in progress (`swipe`), the last wheel event
            let swipe = null, lastWheel = -1e9;
            const slotPx = () => spacing * width * zoom * unitPx;
            // the ring: a slot's place relative to the middle, the nearest way round; the slot of colour i nearest to x
            const around = d => d - twins.length * Math.round(d / twins.length);
            const nearest = (i, x) => x + around(i - x);
            const colourAt = x => ((Math.round(x) % twins.length) + twins.length) % twins.length;
            const cardUnder = () => {
                const hit = raycaster.intersectObjects(cards.filter(c => c.state === 'home').map(c => c.group), true)[0];
                let o = hit?.object;
                while (o && !cards.some(c => c.group === o)) o = o.parent;
                return o && { card: cards.find(c => c.group === o), point: hit.point };
            };

            const setNdc = e => ndc.set((e.clientX / viewW) * 2 - 1, -((e.clientY + (edge ? scrollY : 0)) / viewH) * 2 + 1);
            const onMove = e => {
                if (swipe) {
                    const t = performance.now(), step = (swipe.lastX - e.clientX) / slotPx();
                    vel = lerp(vel, step / Math.max(0.008, (t - swipe.lastT) / 1000), 0.5);
                    swipe.raw += step;
                    offset = swipe.raw;
                    swipe.moved = Math.max(swipe.moved, Math.abs(e.clientX - swipe.x));
                    swipe.lastX = e.clientX;
                    swipe.lastT = t;
                }
                if (grab || e.pointerType !== 'touch') setNdc(e);
                if (e.pointerType !== 'touch') pointer.inside = true;
            };
            // which console is under the pointer: the index of its colour
            const consoleUnder = () => {
                const hit = raycaster.intersectObjects([device, ...twins.filter(t => t.group.visible).map(t => t.group)], true)[0];
                if (!hit) return -1;
                const twin = twins.findIndex(t => t.twin.getObjectById(hit.object.id));
                return twin >= 0 ? twin : current;
            };
            // which of the consoles beside the open one is under the pointer
            const twinUnder = () => {
                const hit = raycaster.intersectObjects(twins.filter(t => t.group.visible).map(t => t.group), true)[0];
                return hit ? twins.findIndex(t => t.twin.getObjectById(hit.object.id)) : -1;
            };
            const onLeave = () => { pointer.inside = false; };
            const toggles = [hinge, power];
            // capture phase: a card on top of the screens takes the press before the DOM under it
            const onDown = e => {
                swallow = false;
                setNdc(e);
                raycaster.setFromCamera(ndc, camera);
                // browsing, the whole view is the carousel's handle
                if (live.current.browsing) {
                    if (e.target !== gl.domElement) return;
                    swipe = { x: e.clientX, lastX: e.clientX, lastT: performance.now(), raw: offset, moved: 0, at: consoleUnder() };
                    vel = 0;
                    return;
                }
                // a card is taken by a press on the scene (the room or a screen), not on something laid over it
                const under = (e.target === gl.domElement || topEl.contains(e.target) || bottomEl.contains(e.target)) && cardUnder();
                if (under) {
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;   // and the click that follows
                    grab = under.card;
                    grab.state = 'drag';
                    // keep the point you took it by under the pointer
                    grab.offset.subVectors(under.point, grab.pos).setZ(0);
                    return;
                }
                if (topEl.contains(e.target) || bottomEl.contains(e.target)) {
                    const glass = raycaster.intersectObject(model, true)[0];
                    if (glass) { bump(glass.point, 0.6); tapped = performance.now(); }
                    return;
                }
                if (e.target !== gl.domElement) return;
                // a console beside it: the carousel, starting there
                const other = peek > 0.5 ? twinUnder() : -1;
                if (other >= 0) {
                    startAt = nearest(other, offset);
                    return live.current.onBrowse?.(other);
                }
                if (onSwitch && live.current.open) return live.current.onToggle?.();   // (the page slides the switch)
                const hit = raycaster.intersectObjects([...pressable, ...toggles], true)[0];
                if (!hit) {
                    const body = raycaster.intersectObject(model, true)[0];
                    if (body) bump(body.point, 0.6);
                }
                if (!live.current.open) return live.current.onToggle?.(); // shut: a click anywhere opens it
                if (!hit) return;
                let o = hit.object;
                while (!toggles.includes(o) && !pressable.includes(o)) o = o.parent;
                if (toggles.includes(o)) return live.current.onToggle?.();
                // the d-pad's arm is the side of its centre that was hit (up is towards the hinge, -z)
                const hitAt = o.worldToLocal(hit.point.clone());
                const dir = Math.abs(hitAt.x) > Math.abs(hitAt.z) ? (hitAt.x < 0 ? 'left' : 'right') : (hitAt.z < 0 ? 'up' : 'down');
                press(o, dir);
                live.current.onButton?.(o.name, dir);
            };
            const onUp = () => {
                if (swipe) {
                    const done = swipe;
                    swipe = null;
                    // a tap picks the console under it; a drag lets go with its speed and settles on the nearest
                    if (done.moved < 8 && done.at >= 0) live.current.onPickShell?.(done.at);
                    else browseGoal = Math.round(offset + vel * 0.25);
                    return;
                }
                if (!grab) return;
                const c = grab;
                grab = null;
                // let go over the console: it asks for the card. Anywhere else it floats back to its place
                if (near > 0.5) {
                    c.state = 'held';
                    wanted = c.i;
                    live.current.onInsert?.(c.i);
                } else c.state = 'home';
            };
            // browsing, the wheel (or a two-finger swipe) moves the row: a mouse's notch is one console
            const onWheel = e => {
                if (!live.current.browsing) return;
                e.preventDefault();
                const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                if (e.deltaMode === 1 || Math.abs(d) >= 60) {
                    browseGoal = Math.round(browseGoal) + Math.sign(d);
                    lastWheel = -1e9;
                    return;
                }
                offset += d / slotPx();
                vel = 0;
                lastWheel = performance.now();
                browseGoal = Math.round(offset);
            };
            const onClick = e => {
                if (!swallow) return;
                swallow = false;
                e.preventDefault();
                e.stopPropagation();
            };
            // at rest it draws 30 frames a second: nothing pressed, moved or changed for STILL ms, nothing on its way (the
            // entrance, a card going in, a drag, the head talking, the move to /fireworks). Its float and the room's waves
            // are slow enough; the next move or change brings it back to 60 at once
            const STILL = 3000, born = performance.now();
            let stirred = born, props = [];
            const stir = () => { stirred = performance.now(); };
            window.addEventListener('pointermove', onMove);
            for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'ds-press']) window.addEventListener(type, stir, { passive: true });
            window.addEventListener('pointerdown', onDown, true);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            window.addEventListener('click', onClick, true);
            window.addEventListener('wheel', onWheel, { passive: false });
            document.documentElement.addEventListener('mouseleave', onLeave);

            const up = new THREE.Vector3(0, 1, 0);
            const slotAt = new THREE.Vector3(), outward = new THREE.Vector3(), entry = new THREE.Vector3(), inside = new THREE.Vector3();
            const front = new THREE.Vector3(), rise = new THREE.Vector3(), aside = new THREE.Vector3();
            const facing = new THREE.Matrix4(), qFace = new THREE.Quaternion(), qSwing = new THREE.Quaternion(), qFlip = new THREE.Quaternion(), euler = new THREE.Euler();
            let spin = motion ? 0 : 1, s = 0, last = performance.now(), shown = false, drop = 3, fall = 0, jaw = -1, cornered = 0, tiltX = 0, tiltY = 0;
            let inked = true;   // the top layer has something on it (a card over a screen); without, it's cleared once and left
            let hidAt = -Infinity;
            const panes = [node('screen_bottom'), node('screen_top')], lit = [[0, 0, 0, 0], [0, 0, 0, 0]];
            // the ring: `offset` (a slot, unbounded) springs to the chosen console the short way round; the front one keeps
            // its colour until it has left the view
            let offset = live.current.shellIndex, vel = 0, current = -1, spacing = FAR, spacingVel = 0;
            // browsing: the row's size (1 full, SMALL in the carousel), where it settles (and where the next one starts,
            // if asked for from beside the console), the one reported in the middle
            let zoom = 1, zoomVel = 0, browseGoal = offset, startAt = null, wasBrowsing = false, reported = -1, crowd = 0, crowdVel = 0;
            // the colours either side, outside the carousel: how far in (`peek`), the one pointed at
            let peek = 0, peekVel = 0, peekHover = -1;
            // the pointer near the power switch (on the right side): how far the console has turned it out
            // (and it's under the pointer, give or take: the slider itself is a small target)
            let reach = 0, reachVel = 0, switchPx = Infinity, onSwitch = false;
            const switchAt = new THREE.Vector3();
            // a card swap: `phase` close > tilt > out (the old card) > fly (the new one) > back; `bow` tips the console
            // towards `side`, `attend` leans it towards a card held near
            let phase = null, swapSide = 1, bow = 0, bowVel = 0, attend = 0, attendVel = 0, attendSide = 1, dealt = 0;
            const wear = i => {
                current = i;
                paint(materials, live.current.shells[i]);
                // each colour has its own card in it (`slots`): shut, the consoles only trade places, so the one this
                // colour had is in at once, and the one in the colour it was stays with that console, in the row
                const mine = live.current.slots?.[i] ?? -1;
                if (mine !== slotted && !phase) {
                    if (slotted >= 0) {
                        const c = Object.assign(cards[slotted], { state: 'home', face: 1, u: 0 });
                        c.pos.copy(c.away);
                        c.vel.set(0, 0, 0);
                    }
                    if (mine >= 0) Object.assign(cards[mine], { state: 'in', face: 0, u: 1 });
                    slotted = wanted = lastCard = mine;
                }
            };
            // a damped spring (stiffness k, damping c): c below 2*sqrt(k) overshoots a little before it settles
            const spring = (x, v, goal, k, c) => { v += ((goal - x) * k - v * c) * dt; return [x + v * dt, v]; };
            const springTo = (x, v, target, k, c) => {
                v.multiplyScalar(Math.max(0, 1 - c * dt)).addScaledVector(tmp.subVectors(target, x), k * dt);
                x.addScaledVector(v, dt);
            };
            let dt = 0;

            // adaptive quality: while frames come too slowly (two 1.5 s windows under 50/s) it steps the sharpness
            // down; with room to spare (three over 57/s) it steps back up. A step down that doesn't help (the
            // rate is capped, or the time goes elsewhere) is undone and not tried again; one needed soon after a step up
            // makes that level the ceiling
            const sharp = sharpest();
            const levels = [sharp, Math.min(sharp, 1.5), Math.min(sharp, 1.25), 1].filter((r, i, all) => i === 0 || r !== all[i - 1]);
            let level = 0, top = 0, bottom = levels.length - 1, raised = -Infinity, probe = 0, slow = 0, fast = 0, frames = 0, since = 0;
            const setLevel = (n, now) => {
                if (n < level) raised = now;
                level = n;
                for (const r of [gl, pen]) r.setPixelRatio(levels[n]);
                resize();
            };
            const govern = (now, gap) => {
                if (gap > 250 || spin < 1) { frames = 0; since = now; return; }
                frames++;
                if (now - since < 1500) return;
                const fps = (frames * 1000) / (now - since);
                frames = 0;
                since = now;
                if (probe) {
                    if (fps < probe + 4) { bottom = level - 1; setLevel(level - 1, now); }
                    probe = slow = fast = 0;
                } else if (fps < 50) {
                    fast = 0;
                    if (++slow >= 2 && level < bottom) {
                        if (now - raised < 5000) top = level + 1;
                        probe = fps;
                        slow = 0;
                        setLevel(level + 1, now);
                    }
                } else if (fps > 57) {
                    slow = 0;
                    if (++fast >= 3 && level > top) { fast = 0; setLevel(level - 1, now); }
                } else slow = fast = 0;
            };

            const tick = now => {
                raf = requestAnimationFrame(tick);
                if (live.current.paused) return;   // covered by the page (/fireworks): nothing to draw
                const { open, talking, working } = live.current, L = live.current;
                const watched = [open, working, L.card, L.chatting, L.browsing, L.shellIndex, L.backdrop, talking];
                if (watched.some((v, i) => v !== props[i])) { props = watched; stirred = now; }
                const fw = glide.at(now);
                const still = now - stirred > STILL && now - born > 6000 && spin === 1 && !phase && !grab && !swipe && !talking && (fw === 0 || fw === 1);
                // about 60 frames a second at most (on a 120 Hz screen every other refresh: twice that would only double
                // the work), 30 at rest
                if (now - last < (still ? 28 : 10)) return;
                const gap = now - last;
                dt = Math.min(0.05, gap / 1000);
                last = now;
                // (the adaptive quality only counts frames when it isn't resting at 30 on purpose)
                if (still) { frames = 0; since = now; } else govern(now, gap);
                // on its way to /fireworks (or back from there): everything goes up out of the window, the backdrop turns cream
                camera.position.y = eyeY - (motion ? fw : 0) * strip;
                blit.material.uniforms.cream.value = fw;

                // entrance: rises from below spinning one and a half turns, shut, and stops with the lid towards you
                spin = Math.min(1, spin + dt / SPIN);
                const target = live.current.shellIndex, browse = live.current.browsing;
                if (spin < 1) { offset = browseGoal = target; vel = 0; if (current !== target) wear(target); }
                // browsing starts at the console in front (or, once the lid is shut, the one tapped beside it); the row
                // follows the hand, then settles on one
                if (browse && !wasBrowsing) browseGoal = nearest(target, offset);
                if (browse && startAt !== null && s === 0) { browseGoal = startAt; startAt = null; }
                if (!browse && wasBrowsing) startAt = null;
                wasBrowsing = browse;
                const home = nearest(target, offset);
                if (browse) {
                    if (!swipe && now - lastWheel > 160) [offset, vel] = motion ? spring(offset, vel, browseGoal, 60, 11) : [browseGoal, 0];
                    const centred = colourAt(offset);
                    if (centred !== reported) { reported = centred; live.current.onCentre?.(centred); }
                } else {
                    reported = -1;
                    [offset, vel] = motion ? spring(offset, vel, home, 70, 11) : [home, 0];
                }
                // the row shrinks once the lid is shut, and grows back (the picked one in front) before it opens
                const zoomGoal = browse && s === 0 ? SMALL : 1;
                [zoom, zoomVel] = motion ? spring(zoom, zoomVel, zoomGoal, 70, 10) : [zoomGoal, 0];
                const switching = current !== target || browse || zoom < 0.97 || Math.abs(offset - home) > 0.02;

                // another card: the page's `card` changed (a drop here, or a tap on the list). Not when it's another colour's
                // own (a colour being picked): that one comes with the colour (`wear`)
                if (live.current.card !== lastCard && live.current.shellIndex === current) wanted = lastCard = live.current.card;
                if (!phase && wanted !== slotted && spin === 1) {
                    if (motion) {
                        phase = 'close';
                        swapSide = cards[wanted >= 0 ? wanted : slotted].pos.x < 0 ? -1 : 1;
                    } else {
                        if (slotted >= 0) cards[slotted].state = 'home';
                        if (wanted >= 0) cards[wanted].state = 'in';
                        slotted = wanted;
                    }
                }
                const lidOpen = open && !switching && !phase;
                const was = s;
                if (spin === 1) s = motion ? clamp(s + (lidOpen ? dt : -(phase ? 2.4 : 1.3) * dt), END) : lidOpen ? END : 0;
                // the lid lands with a clack
                if (was > 0 && s === 0) bump(hinge.getWorldPosition(local), 0.8);
                if (was < END && s === END) bump(hinge.getWorldPosition(local), 0.3);
                if (phase === 'close' && s === 0) phase = 'tilt';
                const tipped = phase === 'tilt' || phase === 'out' || phase === 'fly';
                if (motion) [bow, bowVel] = spring(bow, bowVel, tipped ? 1 : 0, 80, 9);
                if (phase === 'tilt' && bow > 0.8) {
                    if (slotted >= 0) { phase = 'out'; cards[slotted].state = 'out'; cards[slotted].u = 1; }
                    else phase = 'fly';
                }
                if (phase === 'fly' && wanted < 0) phase = 'back';
                if (phase === 'fly' && !['fly', 'into'].includes(cards[wanted].state)) {
                    if (grab === cards[wanted]) grab = null;
                    cards[wanted].state = 'fly';
                    cards[wanted].high = true;
                }
                if (phase === 'back' && bow < 0.03 && Math.abs(bowVel) < 0.15) phase = null;

                // another console picked: shut, they all look alike, so the front one simply takes its colour (and the screens)
                if (current !== target && s === 0) wear(target);
                const arrive = easeOut(spin);
                // then the lid swings open on the hinge with a small overshoot, and the screens power on
                const unfold = easeOut(s / 0.9), boot = clamp((s - 0.7) / 0.35);
                lid.rotation.x = lerp(0, OPEN, easeBack(s / 0.9));
                model.position.lerpVectors(shutCentre, openCentre, unfold).negate();
                // and turns a little towards the pointer, so the highlights slide over the plastic
                const look = motion && pointer.inside;
                tiltX += ((look ? -ndc.y * 0.05 : 0) - tiltX) * 0.04;
                tiltY += ((look ? ndc.x * 0.09 : 0) - tiltY) * 0.04;
                const pitch0 = lerp(0.6, 0, arrive) + tiltX, yaw0 = lerp(-3 * Math.PI, 0, arrive) + tiltY, roll0 = lerp(0.25, 0, arrive);
                const scale = lerp(0.3, 1, arrive);

                // the knocks settle, bouncing a little
                if (motion) {
                    for (const [x, v] of [[kick.p, kick.v], [kick.r, kick.w]]) {
                        v.multiplyScalar(Math.max(0, 1 - 7 * dt)).addScaledVector(x, -150 * dt);
                        x.addScaledVector(v, dt);
                    }
                    [attend, attendVel] = spring(attend, attendVel, near, 60, 9);
                }

                // the others come in from the sides, growing, while browsing; then shrink away as they part
                const peekOn = spin === 1 && !browse && !working && !phase && besideRoom;
                [peek, peekVel] = motion ? spring(peek, peekVel, peekOn ? 1 : 0, 50, 12) : [peekOn ? 1 : 0, 0];
                const spacingGoal = browse ? BROWSE : peekOn ? beside : FAR;
                [spacing, spacingVel] = motion ? spring(spacing, spacingVel, spacingGoal, 40, 9) : [spacingGoal, 0];
                [crowd, crowdVel] = motion ? spring(crowd, crowdVel, browse ? 1 : 0, browse ? 60 : 90, 13) : [browse ? 1 : 0, 0];
                const small = clamp((1 - zoom) / (1 - SMALL));     // how far into the carousel
                // each console at its place in the row: further ones set back and turned towards the middle, all leaning
                // into the slide; all floating, each in its own time (the open one less, so its screens stay readable)
                const place = (group, halo, slot, u, pose) => {
                    const rel = around(slot - offset), r = clamp(Math.abs(rel)) * Math.sign(rel), focus = 1 - clamp(Math.abs(rel));
                    const side = clamp(Math.abs(rel)) * peek;   // beside the open one: smaller, set back and turned less
                    // in the carousel, the middle one a little bigger
                    const size = scale * zoom * (1 + 0.2 * focus * small) * lerp(1, PEEK, side);
                    const float = motion ? arrive : 0, calm = 1 - 0.6 * u;
                    const bob = Math.sin(now / 1300 + slot * 1.7) * 0.05 * float;
                    const sway = Math.sin(now / 2100 + slot) * 0.02 * float * calm, nod = Math.sin(now / 1700 + slot * 0.7) * 0.015 * float * calm;
                    group.rotation.set(pitch0 - 0.1 * u + nod + (pose?.rx ?? 0), yaw0 - r * lerp(lerp(0.55, 0.4, small), 0.3, peek) + (pose?.ry ?? 0),
                        roll0 - within(vel * 0.025, 0.2) + sway + (pose?.rz ?? 0));
                    group.position.set(rel * spacing * width * zoom + (pose?.x ?? 0), bob * zoom - (1 - arrive) * 3 + (pose?.y ?? 0),
                        -Math.abs(r) * lerp(lerp(1.6, 0.9, small), 0.2, peek) + focus * small * 0.5 + (pose?.z ?? 0));
                    group.scale.setScalar(size);
                    // the shadow halo follows it and its height (shut or open), a little below it; and further back as it turns,
                    // past the side that turns away (or that side goes through it, the shadow drawn over it)
                    halo.position.set(group.position.x + 0.04, group.position.y - 0.12,
                        group.position.z - 0.7 - Math.abs(Math.sin(group.rotation.y)) * (width / 2) * size);
                    halo.scale.set(width / 0.6 * 1.02, lerp(shutHeight, openHeight, u) / 0.6 * 1.02, 1).multiplyScalar(size);
                    halo.material.opacity = arrive * 0.32;
                };
                // the pointer coming near the power switch turns the console's right side out, so the switch can be slid
                // (further away before it turns back)
                switchPx = Infinity;
                if (fine && pointer.inside && !grab && !hovered && !browse && !phase && spin === 1) {
                    power.getWorldPosition(switchAt).project(camera);
                    switchPx = Math.hypot(((switchAt.x - ndc.x) * viewW) / 2, ((switchAt.y - ndc.y) * viewH) / 2);
                }
                const nearSwitch = switchPx < (reach > 0.5 ? 200 : 120);
                if (motion) [reach, reachVel] = spring(reach, reachVel, nearSwitch ? 1 : 0, 45, 13);
                // the front one: knocked about, leaning towards a card held near, tipping its back edge to the card on a swap
                place(device, shadow, current, unfold, {
                    x: kick.p.x, y: kick.p.y - bow * 0.35, z: kick.p.z + attend * 0.12,
                    rx: kick.r.x + bow * 0.42 + attend * 0.05,
                    ry: kick.r.y + bow * swapSide * 0.32 + attend * attendSide * 0.2 - reach * 0.75,
                    rz: kick.r.z - bow * swapSide * 0.18 - attend * attendSide * 0.1,
                });
                twins.forEach((t, i) => {
                    // in the carousel, all of them; otherwise the next ones either side, pointed at a little bigger and further in
                    const rel = around(i - offset);
                    t.lift += ((i === peekHover ? 1 : 0) - t.lift) * (motion ? Math.min(1, dt * 12) : 1);
                    const shown = Math.max(clamp(crowd, 1.2), peek * clamp(2 - Math.abs(rel))) * (1 + 0.12 * t.lift);
                    t.group.visible = t.shadow.visible = i !== current && shown > 0.01;
                    t.twin.position.copy(shutCentre).negate();
                    // its own card in its slot, as far out as one in the front console: a copy (the same meshes, the same
                    // label) of the job's card
                    const own = i === current ? -1 : live.current.slots?.[i] ?? -1;
                    if (own !== t.card) {
                        if (t.copy) t.group.remove(t.copy);
                        t.card = own;
                        t.copy = own >= 0 ? cards[own].group.clone() : null;
                        if (t.copy) {
                            t.twin.updateMatrix();
                            t.copy.position.set(SLOT[0], SLOT[1], SLOT[2] + CARD_H / 2 - SEATED).applyMatrix4(t.twin.matrix);
                            t.copy.quaternion.setFromAxisAngle(up, Math.PI);   // label down, contacts in, as it went in
                            t.copy.scale.setScalar(1);
                            t.copy.visible = true;
                            t.group.add(t.copy);
                        }
                    }
                    place(t.group, t.shadow, i, 0, { x: -Math.sign(rel) * t.lift * peek * 0.06 * width });
                    t.group.scale.multiplyScalar(shown);
                    t.shadow.scale.multiplyScalar(shown);
                });
                // each one's name under it, while browsing
                const tags = labels.current?.children ?? [];
                for (let i = 0; i < tags.length; i++) {
                    const g = i === current ? device : twins[i]?.group;
                    const show = g && browse && small > 0.5 ? clamp((small - 0.5) * 2) * clamp(crowd) : 0;
                    tags[i].style.opacity = show.toFixed(3);
                    if (!show) continue;
                    tmp.copy(g.position).setY(g.position.y - (shutHeight / 2) * g.scale.x - 0.12).project(camera);
                    const focus = 1 - clamp(Math.abs(around(i - offset)));
                    tags[i].style.transform = `translate(${((tmp.x + 1) / 2) * viewW}px, ${((1 - tmp.y) / 2) * viewH}px) translate(-50%, 0) scale(${1 + 0.15 * focus})`;
                    tags[i].classList.toggle('is-centred', focus > 0.5);
                }
                topGlass.material.color.setScalar(boot);
                const on = lidOpen && s > ON;
                if (on !== shown) {
                    shown = on;
                    if (!on) hidAt = now;
                    // off at once, on more slowly: WebGL can't hide the DOM, so it must be gone before the lid swings
                    for (const element of [topEl, bottomEl]) {
                        element.style.transition = `opacity ${on ? 300 : 100}ms var(--ease)`;
                        element.style.opacity = on ? '1' : '0';
                        element.inert = !on;
                    }
                }
                for (const o of pressable) {
                    const p = (o.userData.press *= 0.8), { rest, dir } = o.userData;
                    if (o === dpad) {
                        o.position.y = rest.y - p * 0.01;
                        o.rotation.set(dir === 'up' ? -0.16 * p : dir === 'down' ? 0.16 * p : 0, 0, dir === 'left' ? 0.16 * p : dir === 'right' ? -0.16 * p : 0);
                    } else o.position.y = rest.y - p * 0.025;
                }
                // the switch slides to the end of its slot (towards the hinge), is held there a moment and goes back,
                // easing in and out both ways
                const slid = (now - power.userData.at) / 1000, ease = x => x * x * (3 - 2 * x);
                power.position.z = power.userData.rest.z - 0.1 * (slid < 0.16 ? ease(slid / 0.16) : 1 - ease(clamp((slid - 0.3) / 0.24)));

                // the depth-only copy follows the device; Slot-1 as it is this frame
                device.updateMatrixWorld(true);
                ghostDevice.position.copy(device.position);
                ghostDevice.quaternion.copy(device.quaternion);
                ghostDevice.scale.copy(device.scale);
                ghost.position.copy(model.position);
                ghostLid.rotation.x = lid.rotation.x;
                ghostDevice.updateMatrixWorld(true);
                slotAt.fromArray(SLOT).applyMatrix4(model.matrixWorld);
                outward.set(0, 0, -1).transformDirection(model.matrixWorld);
                front.set(0, 1, 0).transformDirection(model.matrixWorld);   // the way the shut lid faces
                // (offsets at the device's size: it shrinks in the carousel, a card in it with it)
                entry.copy(slotAt).addScaledVector(outward, (CARD_H / 2 + 0.13) * device.scale.x);
                inside.copy(slotAt).addScaledVector(outward, -(CARD_H / 2 - SEATED) * device.scale.x);
                // a card on its way in first stops here: over the slot and in front of the console, clear of it
                rise.copy(entry).addScaledVector(outward, 0.5).addScaledVector(front, 0.9);

                // the cards; `dealt`: how long the work view has been calling them in
                if (live.current.cardInfo !== drawn) {   // the language changed (the badge's "present")
                    drawn = live.current.cardInfo;
                    for (const c of cards) {
                        const { material } = c.label, old = material.map;
                        material.map = cardFace(THREE, drawn[c.i], fonts, logos[c.i]);
                        material.map.anisotropy = old.anisotropy;
                        old.dispose();
                    }
                }
                dealt = working && spin === 1 ? dealt + dt : 0;
                raycaster.setFromCamera(ndc, camera);
                hovered = !grab && pointer.inside ? cardUnder()?.card ?? null : null;
                peekHover = fine && !grab && !hovered && pointer.inside && peek > 0.5 ? twinUnder() : -1;
                onSwitch = reach > 0.5 && switchPx < 45;
                const aimed = grab && raycaster.ray.intersectPlane(dragPlane, at);
                const deviceHalf = (lerp(shutHeight, openHeight, unfold) / 2) * zoom;
                near = 0;
                if (grab) {
                    const dx = Math.max(0, Math.abs(grab.pos.x - device.position.x) - width / 2);
                    const dy = Math.max(0, Math.abs(grab.pos.y - device.position.y) - deviceHalf);
                    near = clamp(1 - Math.hypot(dx, dy) / 1.2);
                    attendSide = grab.pos.x < device.position.x ? -1 : 1;
                }
                for (const c of cards) {
                    if (c.state === 'held' && c.i !== wanted) c.state = 'home';
                    c.lift += ((c === grab || c === hovered ? 1 : 0) - c.lift) * Math.min(1, dt * 12);
                    if (c.state === 'drag') {
                        if (aimed) goal.copy(at).sub(c.offset);
                        if (motion) springTo(c.pos, c.vel, goal, 260, 24);
                        else c.pos.copy(goal);
                    } else if (c.state === 'home') {
                        // floating at its place in the work view, dealt one after another (90 ms apart); anywhere else, away
                        goal.copy(working && (!motion || dealt > 0.05 + c.i * 0.09) ? c.home : c.away);
                        // pointed at, it comes forward; in a hand it rises out of it instead (forward, it'd go into the next)
                        if (hand) goal.y += c.lift * 0.3;
                        else goal.z += c.lift * 0.15;
                        if (motion) {
                            goal.y += Math.sin(now / 1000 + c.i * 2.1) * 0.06;
                            springTo(c.pos, c.vel, goal, working ? 28 : 40, 7);
                        } else c.pos.copy(goal);
                    } else if (c.state === 'held') {
                        // dropped on the console: it steps aside, or the lid would swing through it as it shuts
                        aside.set(device.position.x + swapSide * ((width / 2) * device.scale.x + CARD_W * 0.8), c.pos.y, CARD_Z);
                        if (motion) springTo(c.pos, c.vel, aside, 60, 12);
                        else c.pos.copy(aside);
                    } else if (c.state === 'fly') {
                        // up over the slot in front of the console, still facing you; there it turns over and goes down into it
                        if (c.high && c.pos.distanceTo(rise) < 0.15) c.high = false;
                        springTo(c.pos, c.vel, c.high ? rise : entry, 120, 17);
                        if (!c.high && c.pos.distanceTo(entry) < 0.06 && c.face < 0.05) { c.state = 'into'; c.u = 0; }
                    } else if (c.state === 'into' || c.state === 'out') {
                        // contacts first into the slot, faster and faster, and click; out, it springs up and floats home
                        c.u = clamp(c.u + (c.state === 'into' ? dt / 0.22 : -dt / 0.3));
                        c.pos.lerpVectors(entry, inside, c.u * c.u);
                        if (c.state === 'into' && c.u === 1) {
                            c.state = 'in';
                            slotted = c.i;
                            bump(slotAt, 1.5);
                            phase = 'back';
                        } else if (c.state === 'out' && c.u === 0) {
                            c.state = 'home';
                            c.vel.copy(outward).multiplyScalar(4).addScaledVector(front, 3);   // up and towards you, clear of the lid
                            slotted = -1;
                            phase = wanted >= 0 ? 'fly' : 'back';
                        }
                    } else c.pos.copy(inside);
                    // turned to the camera, swinging a little with its motion; at the slot, square with it and turned over on its
                    // long side, label down and contacts first, the way a card goes into a real one
                    const aligned = (c.state === 'fly' && !c.high) || ['into', 'out', 'in'].includes(c.state);
                    c.face = motion ? clamp(c.face + (aligned ? -2 : 2) * dt) : aligned ? 0 : 1;
                    const turn = c.face * c.face * (3 - 2 * c.face);
                    facing.lookAt(camera.position, c.pos, up);
                    qFace.setFromRotationMatrix(facing);
                    // (in a hand, hardly: side by side, overlapping, their edges would swing through each other)
                    const resting = c.state === 'home', sway = motion && resting ? Math.sin(now / 1300 + c.i) * 0.04 : 0;
                    const swing = hand && resting ? 0.05 : 0.25;
                    euler.set(within(-c.vel.y * 0.04, swing), within(c.vel.x * 0.04, swing), c.roll * (resting ? 1 : 0.3) + sway - within(c.vel.x * 0.05, 0.3));
                    qFace.multiply(qSwing.setFromEuler(euler));
                    c.group.quaternion.slerpQuaternions(device.quaternion, qFace, turn).multiply(qFlip.setFromAxisAngle(up, Math.PI * (1 - turn)));
                    c.group.position.copy(c.pos);
                    const size = lerp(device.scale.x, cardScale, turn);
                    c.group.scale.setScalar(size * (1 + 0.05 * c.lift));
                    c.group.visible = Math.abs(c.pos.x) < edgeW + CARD_W && Math.abs(c.pos.y) < edgeH + CARD_W;
                    // its shadow, on what's behind it: the console (roughly its front), or the room
                    const overDevice = Math.abs(c.pos.x - device.position.x) < (width / 2) * zoom && Math.abs(c.pos.y - device.position.y) < deviceHalf;
                    const back = overDevice ? device.position.z + 0.45 : ROOM_Z;
                    const height = Math.max(0, c.pos.z - back);
                    c.shadow.position.set(c.pos.x + 0.05 * height, c.pos.y - 0.12 * height, back + 0.02);
                    c.shadow.scale.set(CARD_W / 0.6, CARD_H / 0.6, 1).multiplyScalar(size * (1 + 0.12 * height));
                    c.shadow.rotation.z = resting ? c.roll : 0;
                    c.shadow.material.opacity = c.group.visible ? (0.34 * c.face) / (1 + 0.35 * height) : 0;
                }
                // each card on the room's canvas, or on the top one while it (or its shadow) is over a screen that shows,
                // fading out included, with a margin
                const lighted = shown || now - hidAt < 150;
                if (lighted) panes.forEach((g, i) => onView(box.copy(g.geometry.boundingBox).applyMatrix4(g.matrixWorld), lit[i], viewW, viewH));
                let ink = false;
                for (const c of cards) {
                    box.makeEmpty();
                    if (lighted && c.group.visible) box.expandByObject(c.group);
                    if (lighted && c.shadow.material.opacity > 0) box.expandByObject(c.shadow);
                    const r = onView(box, area, viewW, viewH);
                    const over = c.state !== 'in' && lit.some(q => r[0] < q[2] + 24 && r[2] > q[0] - 24 && r[1] < q[3] + 24 && r[3] > q[1] - 24);
                    const layer = over ? penScene : cardScene;
                    if (c.group.parent !== layer) layer.add(c.group, c.shadow);
                    ink ||= over;
                }
                const wantCursor = swipe || grab ? 'grabbing' : browse || hovered ? 'grab' : peekHover >= 0 || onSwitch ? 'pointer' : '';
                if (wantCursor !== cursor) el.style.cursor = cursor = wantCursor;

                // the head drops in every time the screen boots, then watches the pointer
                if (boot === 0) { drop = motion ? 3 : 0; fall = 0; }
                else if (motion) { fall = (fall - drop * 0.015) * 0.86; drop += fall; }
                const talk = motion && talking;
                // in the chat, half its size in the bottom left corner (the page keeps that strip, 60 of 320 px, clear),
                // turned to face the camera there (off the middle, the perspective would show it from the side)
                cornered += ((live.current.chatting ? 1 : 0) - cornered) * (motion ? Math.min(1, dt * 7) : 1);
                rig.scale.setScalar(1 - cornered * 0.5);
                rig.position.set(cornered * -2.7, cornered * -1.7, 0);
                rig.rotation.set(-Math.atan2(-rig.position.y, topCam.position.z), Math.atan2(-rig.position.x, topCam.position.z), 0);
                // it watches the pointer from where it is on the page: as far from the middle of the top screen as it stepped
                switchAt.set(0, 0, 0);
                topGlass.localToWorld(switchAt).project(camera);
                const fromX = switchAt.x, fromY = switchAt.y, topHalf = topCam.position.z * Math.tan((topCam.fov * Math.PI) / 360);
                switchAt.set((rig.position.x / (topHalf * topCam.aspect)) * (SW / 2), (rig.position.y / topHalf) * (SH / 2), 0);
                topGlass.localToWorld(switchAt).project(camera);
                const lookX = ndc.x - (switchAt.x - fromX), lookY = ndc.y - (switchAt.y - fromY);
                const watching = fine && pointer.inside;
                const yaw = (watching ? lookX * 0.35 : 0) + (motion ? Math.sin(now / 1700) * 0.08 : 0);
                const pitch = (watching ? 0.1 + (1 - lookY) * 0.12 : 0.08) + (motion ? Math.sin(now / 2300) * 0.04 : 0) + (talk ? Math.sin(now / 140) * 0.03 : 0);
                head.rotation.y += (yaw - head.rotation.y) * 0.08;
                head.rotation.x += (pitch - head.rotation.x) * 0.08;
                head.rotation.z = motion ? Math.sin(now / 2900) * 0.04 : 0;
                pivot.position.y = 0.55 + (motion ? Math.sin(now / 1100) * 0.05 : 0) + drop;
                headShadow.material.opacity = Math.max(0, 1 - Math.abs(drop) * 0.6);
                const mouth = talk ? (0.5 + 0.5 * Math.sin(now / 60)) * 0.07 : 0;
                if (mouth !== jaw) { jaw = mouth; setJaw(mouth); }

                // the backdrop: morphs to the chosen one, then that one becomes A. A pick made mid-morph waits for it to end
                if (bgFrom === bgTo && live.current.backdrop !== bgTo) { bgTo = live.current.backdrop; sides(); }
                if (bgFrom !== bgTo) {
                    bgMix = motion ? Math.min(1, bgMix + dt / 1.5) : 1;
                    if (bgMix === 1) { bgFrom = bgTo; sides(); bgMix = 0; }
                }
                const bgM = bgMix * bgMix * (3 - 2 * bgMix);
                bgUniforms.uMix.value = bgM;
                bgUniforms.uFade.value = motion ? Math.min(1, bgUniforms.uFade.value + dt / 0.6) : 1;
                if (motion) {
                    // each layer's wave (speed) and palette cycle advance at the blended rates: a change of rate never jumps
                    const A = bgUniforms.uLayA.value, B = bgUniforms.uLayB.value, phase = bgUniforms.uPhase.value;
                    const step = (a, b) => dt * 0.35 * (a + (b - a) * bgM);
                    phase.x += step(A[1].z, B[1].z);
                    phase.y += step(A[0].w, B[0].w);
                    phase.z += step(A[3].z, B[3].z);
                    phase.w += step(A[2].w, B[2].w);
                }

                if (boot > 0) {
                    gl.setRenderTarget(rt);
                    gl.clear();
                    gl.render(topScene, topCam);
                    gl.setRenderTarget(null);
                }
                gl.setRenderTarget(bgTarget);
                gl.clear();
                gl.render(bgScene, bgCamera);
                gl.setRenderTarget(null);
                gl.clear();
                gl.render(blitScene, bgCamera);
                deviceOpen.value = THREE.MathUtils.clamp(lid.rotation.x / OPEN, 0, 1);
                gl.render(scene, camera);
                gl.render(cardScene, camera);   // against the device's depth still in the buffer
                // (the scene's world matrices were brought up to date by its render just above)
                for (const { mark, obj } of screens) obj.matrixWorld.multiplyMatrices(cssUp, mark.matrixWorld);
                cssCamera.copy(camera);
                cssCamera.position.multiplyScalar(CSS_SCALE);
                cssCamera.updateMatrixWorld();
                css.render(cssScene, cssCamera);

                if (ink || inked) pen.clear();
                if (ink) pen.render(penScene, camera);
                // empty, it's hidden: the browser would still lay a transparent window-sized layer over the page every frame
                if (ink !== inked) pen.domElement.style.visibility = ink ? '' : 'hidden';
                inked = ink;
            };
            raf = requestAnimationFrame(tick);
            onReady?.(true);
            // Safari drops a scroll asked for before it knows the page's height (the DOM still says scrolled): ask again
            // what isn't on screen yet, the cards, gets its shaders and textures ready now (on both canvases, with each one's
            // lights), so the first one in view doesn't stall a frame. The tick puts them back where they belong
            cardScene.traverse(o => { for (const key of ['map', 'bumpMap']) if (o.material?.[key]) for (const r of [gl, pen]) r.initTexture(o.material[key]); });
            gl.compileAsync(cardScene, camera).catch(() => {});
            for (const c of cards) penScene.add(c.group, c.shadow);
            pen.compileAsync(penScene, camera).catch(() => {});

            cleanup = () => {
                cancelAnimationFrame(raf);
                observer.disconnect();
                window.removeEventListener('resize', resize);
                window.removeEventListener('pointermove', onMove);
                for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'ds-press']) window.removeEventListener(type, stir);
                window.removeEventListener('pointerdown', onDown, true);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
                window.removeEventListener('click', onClick, true);
                window.removeEventListener('wheel', onWheel);
                window.removeEventListener('ds-press', onPress);
                document.documentElement.removeEventListener('mouseleave', onLeave);
                el.style.cursor = '';
                screens.forEach(({ obj }) => obj.removeFromParent());
                [topEl, bottomEl].forEach((element, i) => {
                    element.removeAttribute('style');
                    element.removeAttribute('draggable');
                    element.firstElementChild.removeAttribute('style');
                    element.inert = false;
                    homes[i].appendChild(element);
                });
                rt.dispose();
                bgTarget.dispose();
                env.dispose();
                pmrem.dispose();
                gl.dispose();
                pen.dispose();
                el.replaceChildren();
            };
        })().catch(() => !disposed && onFail?.(true)); // onReady and onFail should be stable, e.g. state setters

        return () => { disposed = true; cleanup(); };
    }, [top, bottom, onReady, onFail]);

    // shut, the whole scene is the button that opens it. Over it, the consoles' names (placed by the tick, browsing only)
    return (
        <>
            <div ref={mount} inert={paused} className={`scene fixed inset-0 ${open ? '' : 'cursor-pointer'} ${paused ? 'invisible' : ''}`} />
            <div ref={labels} aria-hidden="true" className="scene pointer-events-none fixed inset-0 z-10 overflow-hidden">
                {shellNames?.map((name, i) => (
                    <span key={i} style={{ opacity: 0 }} className="pixel absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#6f757d] bg-white/90 px-3 py-1 text-[13px] text-[#3a4048] shadow-md transition-colors duration-200 [&.is-centred]:border-transparent [&.is-centred]:bg-[var(--ds-ink)] [&.is-centred]:text-white">
                        <span className="h-2.5 w-2.5 rounded-full border border-black/30" style={{ background: shells[i]?.body }} />
                        {name}
                    </span>
                ))}
            </div>
        </>
    );
}
