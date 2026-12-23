import { useEffect, useRef } from 'react';
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX, backdropValues } from './backdrop';
import * as glide from './glide';
import { icons } from './TopicIcon';
import { PORTS, makeCable } from './cable';
import { dressCamera } from './cameraCart';
import { terrain } from './terrain';
import { makeWall } from './wall';

// The handheld is a real model in a three.js scene: a DS Lite (public/ds.glb, exported from Blender by scripts/export_ds.py)
// or one of two Game Boys (public/dmg.glb, public/gbc.glb, by scripts/export_gb.py), `kinds` listing them in the carousel's
// rows, top to bottom, and `kind` the one in front.
// On load it spins in shut (off), then the DS's lid opens on its hinge (a Game Boy's switch slides on); the hinge, the power
// switch or (shut) any click toggle it. The pointer near the switch turns that side out, so it can be slid. Start and
// Select are taken off the DS.
// It floats: it bobs, and a press anywhere on it (or on the page, below) knocks it back a little on a spring. A Game Boy
// leans towards a file dragged over the page (`lure`, a ref: { x, y } of its pointer, or null).
// Its buttons work both ways: a click on one calls onButton(name, direction), and a `ds-press` window event
// ({ detail: { name, dir } }) moves one, so the page can show the press behind any action.
// Each console's colours (`kinds[k].shells`, named by `shellNames`) are a ring, `picks[k]` the colour of each. While
// `browsing` it shuts and comes in as a carousel of small shut consoles, each labelled, a row per console: a drag, a swipe,
// the wheel or the d-pad's left and right move the row in the middle, up and down (or a vertical swipe) go to the row
// above or below (onCentre(k, i) reports the one in the middle); a tap on one picks it, onPickShell(k, i): the page's new
// `kind` and `picks` zoom it back in and open it, and the others shrink away. Otherwise the next colours either side wait
// at the view's edges, shut; a tap on one asks for the carousel (onBrowse(k, i)), which starts there.
// `cards` are the jobs: game cards for the DS, cartridges for a Game Boy, floating beside the console while `working` (the
// work view), always turned to the camera. Drag one over the console and let go, and it asks for it (onInsert(i)); `card`
// is the one inside. Swapping, it shuts (goes off), tips its back edge towards the card, the old one pops out and the new
// one clicks into the slot, then it sits back up and opens; `slots[k][i]` is the one in each console and colour.
// The DS's top screen shows the low-poly head at handheld resolution; on a Game Boy the head is a sticker. The screens'
// DOM (the DS's two, a Game Boy's one: `bottom`) is placed in 3D by CSS3DRenderer, so it stays sharp, clickable and indexable.
const OPEN = -2.78;                 // the DS's lid angle when open; 0 is shut
const SPIN = 1.4;                   // seconds of the spinning entrance
const END = 1.15;                   // seconds from shut to open and lit; closing plays it backwards
const SW = 1.684, SH = SW * 0.75;   // the 4:3 area used inside each of the DS's screen recesses (model units)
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
const CARD_Z = 0.7, DRAG_Z = 1.5, ROOM_Z = -0.7, STICKER = 0.5;    // the cards' depth at rest and held, the room's (their shadows); a sticker's width
// on its front, the sticker almost all of it, in a recess (a raised rim around it, wider below, where an arrow points the
// way in); measured off a real card
const LABEL_W = 0.83, LABEL_H = 0.91, LABEL_Y = 0.038, RIM = 0.012;
// each console: its model; its screen's DOM layout (px; Handheld zooms it to the screen); the buttons that press; when its
// screen comes on (of END); how far a card's end stays out of the slot (a Game Boy's cartridge sinks a little below its
// mouth); a Game Boy's switch (it stays where it's slid: the axis it slides along, how far from OFF to ON, the model
// being ON; on the top edge, or a side), its cartridges' plastic (a job's own if it has one) and the name on their labels
export const MODELS = {
    ds: { url: '/ds.glb', ui: [320, 240], buttons: ['dpad', 'btn_a', 'btn_b', 'btn_x', 'btn_y'], on: 0.85, brand: ['NINTENDO', 'DS'] },
    dmg: { url: '/dmg.glb', ui: [160, 144], buttons: ['dpad', 'btn_a', 'btn_b', 'btn_start', 'btn_select'], on: 0.3, seated: -0.018,
        switch: { axis: 'x', travel: 0.158, top: true }, cart: '#bdb8ba', brand: ['GAME', 'BOY'] },
    gbc: { url: '/gbc.glb', ui: [160, 144], buttons: ['dpad', 'btn_a', 'btn_b', 'btn_start', 'btn_select'], on: 0.3, seated: -0.012,
        switch: { axis: 'z', travel: -0.126 }, brand: ['GAME BOY', 'COLOR'] },
};

const clamp = (x, max = 1) => Math.max(0, Math.min(max, x));
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);
const easeBack = x => { const u = clamp(x) - 1; return 1 + 2.5 * u * u * u + 1.5 * u * u; };
const within = (x, max) => Math.max(-max, Math.min(max, x));

// holographic foil on a sticker's material: a diffraction grating's rainbow in bands across it, sliding as it turns
// against the eye (the console floats and turns to the pointer, a flap curls), with a little glitter; where the foil
// shows, `mask` white (a clear one's logo, a printed one's ground under its ink), or faintly all over (the head's photo:
// a laminate). Laid on as light of its own, so it shines in any light, as foil does. Kept in `material.foil` (a clone
// doesn't carry it: lay it on again)
const FOIL = { clear: [0.2, 0.9], print: [0.5, 0.75], laminate: [0.6, 0.25] };   // how much the ink tints it, how strong
function foil(material, mask, kind) {
    const [tint, strength] = FOIL[kind];
    material.foil = { mask: { value: mask }, kind };
    material.customProgramCacheKey = () => `foil:${kind}`;
    material.onBeforeCompile = shader => {
        shader.uniforms.foilMask = material.foil.mask;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D foilMask;')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            {
                float f = ${mask ? 'texture2D(foilMask, vMapUv).r' : '1.0'} * ${strength.toFixed(2)};
                vec3 V = normalize(vViewPosition);
                float phase = (vMapUv.x + vMapUv.y) * 2.0 + length(vMapUv - vec2(0.3, 0.8)) * 0.9
                    + (normal.x * 0.8 + normal.y * 0.6) * 10.0 + (V.x * 0.6 - V.y * 0.8) * 6.0;
                vec3 rainbow = 0.55 + 0.45 * cos(6.2832 * (phase + vec3(0.0, 0.33, 0.67)));
                float glint = 0.55 + 0.45 * cos(3.1416 * phase + 1.0);
                float h = fract(sin(dot(floor(vMapUv * 90.0), vec2(12.9898, 78.233))) * 43758.5453);
                float sparkle = step(0.92, h) * pow(max(0.0, cos(6.2832 * (h * 7.0 + phase * 1.7))), 24.0);
                totalEmissiveRadiance += (rainbow * mix(vec3(1.0), diffuseColor.rgb, ${tint.toFixed(2)}) * glint + sparkle) * f;
            }`);
    };
}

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

// a card's (or a cartridge's) sticker, laid out like a real one: a white band on top with the console's name, the art (the
// company's logo, or its name, on its own background; a tab rises into the band), a round badge with the years, the
// role and the company's name in a pill beside it, a white band below with the card's code. `aspect`: the sticker's w/h
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
function cardFace(THREE, { name, period, role, color, logoBg = '#eef0f2' }, fonts, logo, { brand = MODELS.ds.brand, aspect = LABEL_W / LABEL_H } = {}) {
    const w = 512, h = Math.round(w / aspect);
    // white, or dark on a light colour
    const light = hex => [1, 3, 5].reduce((sum, i, j) => sum + [0.2126, 0.7152, 0.0722][j] * (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2, 0) > 0.3;
    const on = hex => (light(hex) ? '#181818' : '#fff');
    return canvasTexture(THREE, w, h, g => {
        g.fillStyle = '#f6f6f3';
        g.fillRect(0, 0, w, h);
        g.textBaseline = 'middle';

        brandBand(g, w, h, brand, fonts);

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

// the console's name across a label's top: a light word, letter-spaced, and a heavy one (typed in the site's font, not the logo)
function brandBand(g, w, h, [first, second], fonts) {
    g.fillStyle = '#1b1b1b';
    g.font = `600 ${Math.round(h * 0.05)}px ${fonts.body}`;
    g.letterSpacing = `${Math.round(w * 0.012)}px`;
    const firstW = g.measureText(first).width;
    g.font = `900 ${Math.round(h * 0.1)}px ${fonts.body}`;
    g.letterSpacing = '0px';
    const x = (w - firstW - w * 0.015 - g.measureText(second).width) / 2;
    g.fillText(second, x + firstW + w * 0.015, h * 0.088);
    g.font = `600 ${Math.round(h * 0.05)}px ${fonts.body}`;
    g.letterSpacing = `${Math.round(w * 0.012)}px`;
    g.fillText(first, x, h * 0.092);
    g.letterSpacing = '0px';
}

// a dropped game's cartridge label (the page's `game`): a known game's is its box's art as its label has it (`cover.js`):
// all of its picture but the row of badges along its bottom (an eighth of it), as high as the label, and either side the
// colour of its edge, its edge faded into it (a plain ground carries on; a busy one fades out; art cut where the box's band
// was fades too). Else the console's name, its busiest early frame (a ROM has no art: `peek` in emu/gb.js) in big pixels,
// on its corner's colour, and its title from the header
function gameFace(THREE, { title, art, box }, fonts, { brand, aspect }) {
    const w = 512, h = Math.round(w / aspect);
    if (box) return canvasTexture(THREE, w, h, g => {
        const sh = Math.round(art.height * 0.88), k = h / sh, dw = Math.round(art.width * k), x = Math.round((w - dw) / 2);
        const edge = side => {
            const d = art.getContext('2d').getImageData(side ? art.width - 3 : 0, 0, 3, sh).data, sum = [0, 0, 0];
            for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c];
            return `rgb(${sum.map(v => Math.round(v / (d.length / 4))).join(' ')})`;
        };
        const pic = document.createElement('canvas');
        Object.assign(pic, { width: dw, height: h });
        const p = pic.getContext('2d');
        p.imageSmoothingQuality = 'high';
        p.drawImage(art, 0, 0, art.width, sh, 0, 0, dw, h);
        if (x > 0) {
            g.fillStyle = edge(0);
            g.fillRect(0, 0, w / 2, h);
            g.fillStyle = edge(1);
            g.fillRect(w / 2, 0, w / 2, h);
            const fade = p.createLinearGradient(0, 0, dw, 0), f = 0.07;
            fade.addColorStop(0, 'transparent');
            fade.addColorStop(f, '#000');
            fade.addColorStop(1 - f, '#000');
            fade.addColorStop(1, 'transparent');
            p.globalCompositeOperation = 'destination-in';
            p.fillStyle = fade;
            p.fillRect(0, 0, dw, h);
        }
        g.drawImage(pic, x, 0);
    });
    return canvasTexture(THREE, w, h, g => {
        g.fillStyle = '#f6f6f3';
        g.fillRect(0, 0, w, h);
        g.textBaseline = 'middle';
        brandBand(g, w, h, brand, fonts);
        const top = h * 0.17, bottom = h * 0.8, room = w * 0.9;
        if (art) {
            const [r, gr, b] = art.getContext('2d').getImageData(0, 0, 1, 1).data;
            g.fillStyle = `rgb(${r} ${gr} ${b})`;
            g.fillRect((w - room) / 2, top, room, bottom - top);
            const k = Math.min(room / art.width, (bottom - top) / art.height);
            g.imageSmoothingEnabled = false;   // (in big pixels)
            g.drawImage(art, (w - art.width * k) / 2, (top + bottom - art.height * k) / 2, art.width * k, art.height * k);
        }
        g.textAlign = 'center';
        g.fillStyle = '#1b1b1b';
        let size = h * 0.1;
        g.font = `900 ${size}px ${fonts.body}`;
        while (g.measureText(title).width > w * 0.86 && size > 12) g.font = `900 ${(size -= 2)}px ${fonts.body}`;
        g.fillText(title, w / 2, h * 0.895);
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

export default function Handheld({ top, bottom, open, talking, kinds, kind, picks, working, browsing, cards: cardInfo, card, slots, backdrop, chatting, paused, lure, game, shooting, photos, photoKeys,
    volume, onToggle, onButton, onPickShell, onBrowse, onCentre, onInsert, onSeated, onLit, onVolume, onLink, onReady, onFail }) {
    const mount = useRef(null);
    const labels = useRef(null), hint = useRef(null);
    const live = useRef({});
    live.current = { open, talking, kinds, kind, picks, working, browsing, chatting, cardInfo, card, slots, backdrop, paused, lure, game, shooting, photos, photoKeys, volume, onToggle, onButton, onPickShell, onBrowse, onCentre, onInsert, onSeated, onLit, onVolume, onLink };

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
            // the rows and the models their colours are: a DS's are all the DS, the Game Boy's are the colour one's but one, the
            // original (each colour's `model`)
            const specs = live.current.kinds;
            const modelOf = (spec, shell) => shell.model ?? spec.name;
            const names = [...new Set(specs.flatMap(spec => spec.shells.map(shell => modelOf(spec, shell))))];
            // everything downloads at once (the models are preloaded by index.html), three.js included. A row with a model that
            // doesn't come is left out of the carousel; without the DS's there's no scene
            const [THREE, { CSS3DRenderer, CSS3DObject }, { GLTFLoader }, { MeshoptDecoder }, { mergeVertices, mergeGeometries }, data, logos, , glbs, face] = await Promise.all([
                import('three'),
                import('three/examples/jsm/renderers/CSS3DRenderer.js'),
                import('three/examples/jsm/loaders/GLTFLoader.js'),
                import('three/examples/jsm/libs/meshopt_decoder.module.js'),   // the models are meshopt-compressed
                import('three/examples/jsm/utils/BufferGeometryUtils.js'),
                fetch('/head.json').then(r => r.json()),
                Promise.all(live.current.cardInfo.map(c => (c.logo ? image(c.logo) : null))),
                document.fonts.load(`900 40px ${fonts.body}`).catch(() => {}),
                Promise.all(names.map(name => fetch(MODELS[name].url).then(r => (r.ok ? r.arrayBuffer() : null), () => null))),
                new Promise((resolve, reject) => Object.assign(new Image(), { onload: e => resolve(e.target), onerror: reject, src: '/head.png' })),
            ]);
            const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
            const gltfs = await Promise.all(glbs.map(b => b && loader.parseAsync(b, '').catch(() => null)));
            if (disposed) return;
            if (!gltfs[names.indexOf('ds')]) throw new Error('no DS');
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
                // (reading a shader's log back waits for the GPU, the first time each one is used)
                r.debug.checkShaderErrors = import.meta.env.DEV;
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

            // the top layer: the devices as depth only, and the cards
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

            const haloTexture = canvasTexture(THREE, 128, 128, halo);
            const square = new THREE.PlaneGeometry(1, 1);
            const makeShadow = into => into.add(new THREE.Mesh(square,
                new THREE.MeshBasicMaterial({ map: haloTexture, transparent: true, depthWrite: false, toneMapped: false }))).children.at(-1);

            // the source materials are Cycles diffuse/glossy mixes glTF can't carry: rebuilt here by name, one set per console.
            // Satin plastic under a soft clear coat, coloured by paint(); the consoles in the row are off (LED dark).
            // Ambient occlusion is baked into the models (scripts/export_ds.py, export_gb.py): the creases (buttons in their
            // holes, the hinge, the seam round the lid) darken the way they do under real light. The DS's map holds the lid
            // open in R and shut in G, mixed by `aoOpen` (the lid's angle, 0 shut to 1 open; the row stays shut; a Game
            // Boy's channels are the same), and multiplies the final colour
            const deviceOpen = { value: 1 };
            const occlude = open => shader => {
                shader.uniforms.aoOpen = open;
                shader.fragmentShader = 'uniform float aoOpen;\n' + shader.fragmentShader.replace('#include <aomap_fragment>', '')
                    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tvec2 ao = texture2D(aoMap, vAoMapUv).rg;\n\tgl_FragColor.rgb *= mix(1.0, mix(ao.g, ao.r, aoOpen), aoMapIntensity);');
            };
            // a Game Boy: the shell, the lens round the screen (a glossy coat), A and B, the d-pad, the rubber Start and Select,
            // the printing, the LCD as it looks unlit (under the DOM once on), the LED
            const gameBoy = ({ lcd, lens }) => on => ({
                Material: new THREE.MeshPhysicalMaterial({ roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.5, sheen: 0.5, sheenRoughness: 0.7 }),
                bezel: new THREE.MeshPhysicalMaterial({ roughness: lens, clearcoat: 1, clearcoatRoughness: 0.08 }),
                button: new THREE.MeshPhysicalMaterial({ roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.3 }),
                dpad: new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.4 }),
                rubber: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
                print: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
                metal: new THREE.MeshStandardMaterial({ color: '#8d9096', metalness: 1, roughness: 0.4 }),
                screen: new THREE.MeshPhysicalMaterial({ color: lcd, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04 }),
                lights: new THREE.MeshBasicMaterial({ color: on ? '#ff3a24' : '#3b1512', toneMapped: false }),
                // in the colours they come in: the switch, black plastic in the ports and wheels, the red printing
                switch: new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5 }),
                dark: new THREE.MeshStandardMaterial({ roughness: 0.7 }),
                print_red: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
            });
            const KEEP = ['switch', 'dark', 'print_red'];
            const MATERIALS = {
                ds: on => ({
                    // a soft sheen at grazing angles: moulded toy plastic rather than a CG surface (coloured by paint(): a white
                    // one greyed a coloured shell's edges seen side on, like the back edge when it tips for a card)
                    Material: new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.4, sheen: 0.5, sheenRoughness: 0.7 }),
                    back: new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.3, envMapIntensity: 0.8 }),
                    button: new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.3 }),
                    button_text: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
                    screen: new THREE.MeshPhysicalMaterial({ color: '#060709', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02 }),
                    lights: new THREE.MeshBasicMaterial({ color: on ? '#46ff2e' : '#1f2a1f', toneMapped: false }),
                }),
                dmg: gameBoy({ lcd: '#7b8a50', lens: 0.3 }),   // the DMG's unlit LCD is olive
                gbc: gameBoy({ lcd: '#4f524c', lens: 0.12 }),  // the colour one's, a dark silvery grey; its lens is glossy black
            };
            const dress = (K, root, on) => {
                const set = MATERIALS[K.name](on);
                const open = on ? deviceOpen : { value: 0 };   // (a Game Boy's channels are all the same)
                if (K.aoMap) for (const m of Object.values(set)) { m.aoMap = K.aoMap; m.onBeforeCompile = occlude(open); }
                root.traverse(o => {
                    const name = o.isMesh && o.material.name;
                    if (!set[name]) return;
                    if (KEEP.includes(name)) set[name].color.copy(o.material.color);
                    set[name].name = name;   // (a sticker stays off `print`)
                    o.material = set[name];
                });
                return set;
            };
            const paint = (K, set, shell) => {
                set.Material.color.set(shell.body);
                // the sheen in the shell's own hue at full brightness: about white on a black or white console, gold on a gold one
                const sheen = set.Material.sheenColor.set(shell.body);
                sheen.multiplyScalar(1 / (Math.max(sheen.r, sheen.g, sheen.b) || 1));
                if (K.name === 'ds') {
                    set.back.color.set(shell.body);
                    set.button.color.set(shell.button);
                    set.button_text.color.set(shell.text);
                    return;
                }
                set.bezel.color.set(shell.bezel);
                set.button.color.set(shell.button);
                set.dpad.color.set(shell.dpad);
                set.rubber.color.set(shell.rubber);
                set.print.color.set(shell.print);
            };

            // the models' fixes. The exports' normals give each corner the plain average of its faces, so a big face and a thin
            // bevel weigh the same and the light shows the face's triangle diagonal. Recomputed weighted by area: big faces
            // stay even. The occlusion map's UVs are left out of the merge (their seams would split the normals), and the
            // normals are carried back onto the model's own vertices: mergeVertices keeps the corners in order
            const renormal = (model, K) => model.traverse(o => {
                if (!o.isMesh) return;
                K.aoMap ??= o.material.aoMap;
                const g = o.geometry, uv = g.getAttribute('uv');
                g.deleteAttribute('normal');
                if (uv) g.deleteAttribute('uv');
                const merged = mergeVertices(g);
                merged.computeVertexNormals();
                if (!g.index) { g.setAttribute('normal', merged.getAttribute('normal')); return; }
                const from = merged.getAttribute('normal').array, to = new Float32Array(g.getAttribute('position').count * 3);
                for (let i = 0; i < g.index.count; i++) to.set(from.subarray(merged.index.getX(i) * 3, merged.index.getX(i) * 3 + 3), g.index.getX(i) * 3);
                g.setAttribute('normal', new THREE.BufferAttribute(to, 3));
                if (uv) g.setAttribute('uv', uv);
            });
            // where sharp edges meet flat faces (the DS's hinge and lid's barrel, all over the DMG), normals averaged across those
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
                for (let i = 0; i < at.count; i++) (corners.get(key(i)) ?? corners.set(key(i), []).get(key(i))).push(Math.floor(i / 3));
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
            // the DS's own: its hinge, its Start and Select, its power switch
            const fixDs = (model, K) => {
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
                const aoMap = K.aoMap;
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
            };

            // screens: the DS's bottom faces +y in its node, its top -y (its lid is modelled shut), a Game Boy's `screen` +y, all
            // with up away from the hinge (the top edge). A marker on each: where its DOM goes (anchorOn)
            const anchorOn = (mesh, side) => {
                mesh.geometry.computeBoundingBox();
                const centre = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
                const anchor = new THREE.Group();
                anchor.position.copy(centre);
                anchor.position.y -= side * 0.003;
                anchor.rotation.x = side * Math.PI / 2;
                mesh.add(anchor);
                const mark = new THREE.Object3D();
                anchor.add(mark);
                return { anchor, mark };
            };

            // each model: fixed, a pristine copy for the rows' consoles and the depth-only layer (made before the screens are
            // attached), its parts, where it sits, its slot
            let cartSource = null;
            const PARTS = Object.fromEntries(names.map((name, n) => {
                const gltf = gltfs[n];
                if (!gltf) return [name, null];
                const M = MODELS[name], model = gltf.scene;
                const K = { name, ui: M.ui, on: M.on, aoMap: null, model, style: name === 'ds' ? 'card' : 'cart' };
                // the cartridge in dmg.glb is the one every Game Boy's job is drawn on: taken out before the copies
                const cart = model.getObjectByName('cart');
                if (cart) { cart.removeFromParent(); cartSource ??= cart; }
                renormal(model, K);
                if (cart) renormal(cart, {});
                if (K.name === 'ds') fixDs(model, K);
                // the DMG's shell and its cartridge: sharp edges everywhere
                if (K.name === 'dmg') {
                    const parts = ['dpad', 'btn_a', 'btn_b', 'btn_start', 'btn_select', 'power', 'volume', 'contrast', 'screen'];
                    model.getObjectByName('base').traverse(o => { if (o.isMesh && !parts.some(name => o.name === name || o.parent.name === name)) crease(o); });
                    cart?.traverse(o => { if (o.isMesh) crease(o); });
                }
                const node = name => model.getObjectByName(name);
                // a Game Boy's screen quad and its slot and sticker, read before the copies (the empties are in model space)
                model.updateMatrixWorld(true);
                const at = name => node(name) && model.worldToLocal(node(name).getWorldPosition(new THREE.Vector3()));
                K.slot = K.name === 'ds' ? new THREE.Vector3(...SLOT) : at('slot') ?? new THREE.Vector3();
                K.seated = M.seated ?? SEATED;
                K.stickerAt = at('sticker');
                // the volume wheel, a Game Boy's (the DMG's on its right side, the Color's on its left; none on the DS),
                // turning on an axle front to back. The Color's is cut off inside the shell, its origin not on the axle:
                // the axle is a radius in from its outer edge (`volSide`: 1 right, -1 left; `volTurn`: its whole turn,
                // a little for a cut one, so its cut doesn't show)
                K.volume = node('volume') ?? null;
                if (K.volume) {
                    K.volSide = Math.sign(at('volume').x) || 1;
                    const g = K.volume.geometry, box = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox), r = (box.max.z - box.min.z) / 2;
                    const axle = K.volSide > 0 ? box.max.x - r : box.min.x + r;
                    g.translate(-axle, 0, 0);
                    K.volume.position.x += axle * K.volume.scale.x;
                    K.volTurn = box.max.x - box.min.x > r * 1.9 ? 5 : 0.16;
                }
                K.pristine = model.clone(true);
                const ghost = model.clone(true);
                K.materials = dress(K, model, true);
                if (K.name !== 'ds' && node('screen')) node('screen').material = K.materials.screen;
                K.lid = node('lid') ?? null;
                K.hinge = node('hinge') ?? null;
                K.power = node('power');
                K.dpad = node('dpad');
                K.switch = M.switch;
                K.pressable = M.buttons.map(node).filter(Boolean);
                K.toggles = [K.hinge, K.power].filter(Boolean);
                [...K.pressable, K.power].forEach(o => { o.userData.rest = o.position.clone(); o.userData.press = 0; o.userData.at = -Infinity; o.userData.on = 0; });

                // the screens' markers; their size on the model (the DS's 4:3 area in its recesses, a Game Boy's quad)
                if (K.name === 'ds') {
                    K.marks = { bottom: anchorOn(node('screen_bottom'), -1), top: anchorOn(node('screen_top'), 1) };
                    K.panes = [node('screen_bottom'), node('screen_top')];
                    K.sw = SW;
                } else {
                    const quad = node('screen');
                    K.marks = { bottom: anchorOn(quad, -1) };
                    K.panes = [quad];
                    const size = quad.geometry.boundingBox.getSize(new THREE.Vector3());
                    K.sw = size.x;
                }

                // modelled lying on a table: stand it up so the (bottom) screen faces the camera
                model.rotation.x = Math.PI / 2;
                K.device = new THREE.Group().add(model);
                K.device.visible = false;
                scene.add(K.device);
                K.shadow = makeShadow(scene);
                K.shadow.visible = false;

                // where the model's centre is, shut and open, so it can stay in the middle of the view either way
                const box = new THREE.Box3();
                if (K.lid) K.lid.rotation.x = OPEN;
                box.setFromObject(model);
                K.openCentre = box.getCenter(new THREE.Vector3());
                K.openHeight = box.max.y - box.min.y;
                K.width = box.max.x - box.min.x;
                if (K.lid) K.lid.rotation.x = 0;
                box.setFromObject(model);
                K.shutCentre = box.getCenter(new THREE.Vector3());
                K.shutHeight = box.max.y - box.min.y;

                // the depth-only copy, for the top layer
                ghost.traverse(o => { if (o.isMesh) { o.material = depthOnly; o.renderOrder = -1; } });
                ghost.rotation.x = Math.PI / 2;
                K.ghost = ghost;
                K.ghostDevice = new THREE.Group().add(ghost);
                K.ghostDevice.visible = false;
                K.ghostLid = ghost.getObjectByName('lid') ?? null;
                penScene.add(K.ghostDevice);
                return [name, K];
            }));
            const DS = PARTS.ds;
            // the carousel's rows, one per console, top to bottom as `kinds` lists them: a console for each colour (the front
            // one is a model's `device`, with the screens; the others are off), as wide and tall as the row's biggest
            const ROWS = specs.map((spec, k) => {
                if (spec.shells.some(shell => !PARTS[modelOf(spec, shell)])) return null;
                const twins = spec.shells.map(shell => {
                    const P = PARTS[modelOf(spec, shell)], twin = P.pristine.clone(true);
                    paint(P, dress(P, twin, false), shell);
                    twin.rotation.x = Math.PI / 2;
                    const group = new THREE.Group().add(twin);
                    group.visible = false;
                    scene.add(group);
                    return { P, group, twin, shadow: makeShadow(scene), lift: 0, card: -1, come: 0, comeVel: 0 };
                });
                const width = Math.max(...twins.map(t => t.P.width));
                return { k, twins, width, pitch: width, shutHeight: Math.max(...twins.map(t => t.P.shutHeight)) };
            });

            // the two screens' elements in the CSS scene, placed from the front console's markers each frame. CSS3DRenderer
            // takes world units for CSS pixels: with the model's (a few across) the screens' transforms ran through a
            // perspective term near zero and a scale of 0.003, and Chrome, at the edge of its precision, left the bottom
            // screen out of some frames with the console turned (it blinked). They're drawn in a world CSS_SCALE times
            // bigger (the same picture): the screens copied from the model, and a camera as far again
            const cssScene = new THREE.Scene(), cssCamera = new THREE.PerspectiveCamera(), CSS_SCALE = 1000;
            const cssUp = new THREE.Matrix4().makeScale(CSS_SCALE, CSS_SCALE, CSS_SCALE);
            const objs = { bottom: new CSS3DObject(bottomEl), top: new CSS3DObject(topEl) };
            for (const obj of Object.values(objs)) {
                obj.matrixAutoUpdate = obj.matrixWorldAutoUpdate = false;
                cssScene.add(obj);
            }

            // the DS's top screen: the head at 256x192, under the bubble. Its pixels stay sharp but each one's edge is blended
            // over one screen pixel ("sharp bilinear"): sampled nearest, the grid's rows and lines a texel wide came and went as
            // the console floats, and flickered with it turned sideways (its scale uneven across the screen)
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
            DS.marks.top.anchor.add(topGlass);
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

            // the stickers: the head (drawn once a little turned), the tools from the stack, the projects' and the site's things,
            // each die-cut with a white border round it, on glossy vinyl (see `stickers`, below, for where they go and how they
            // peel). Each one's art is S x S, clear round it; `size` its width, of STICKER
            const designs = await (async () => {
                const S = 256, m = S * 0.1, R = S / 2 - m;
                const shot = document.createElement('canvas');
                shot.width = shot.height = S;
                {
                    const target = new THREE.WebGLRenderTarget(S, S), cam = new THREE.PerspectiveCamera(15, 1, 0.1, 50);
                    cam.position.set(0, 0.6, 10);
                    cam.lookAt(0, 0.6, 0);
                    const background = topScene.background;
                    topScene.background = null;
                    headShadow.visible = false;
                    head.rotation.set(0.12, 0.32, 0.03);
                    pivot.position.y = 0.55;
                    gl.setRenderTarget(target);
                    gl.clear();
                    gl.render(topScene, cam);
                    const px = new Uint8Array(S * S * 4);
                    gl.readRenderTargetPixels(target, 0, 0, S, S, px);
                    gl.setRenderTarget(null);
                    target.dispose();
                    topScene.background = background;
                    headShadow.visible = true;
                    head.rotation.set(0, 0, 0);
                    const pixels = new ImageData(S, S);
                    for (let y = 0; y < S; y++) pixels.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);   // its rows come bottom up
                    shot.getContext('2d').putImageData(pixels, 0, 0);
                }
                // an icon from the site's set (TopicIcon's) as a picture in one colour: its svg written out from the element
                const iconImage = async (name, color) => {
                    let el = icons[name]({});
                    while (typeof el.type === 'function' && !el.props.attr) el = el.type(el.props);   // (a wrapper: the icon inside)
                    const attrs = props => Object.entries(props).filter(([k, v]) => !['children', 'key', 'style', 'className'].includes(k) && v != null && typeof v !== 'object')
                        .map(([k, v]) => ` ${/^(stroke|fill|clip)[A-Z]/.test(k) ? k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`) : k}="${String(v).replace(/currentColor/g, color)}"`).join('');
                    const write = n => (Array.isArray(n) ? n.map(write).join('') : n && typeof n === 'object' ? `<${n.type}${attrs(n.props)}>${write(n.props.children)}</${n.type}>` : '');
                    const root = { xmlns: 'http://www.w3.org/2000/svg', width: S, height: S, stroke: color, fill: color, strokeWidth: 0, ...el.props.attr };
                    const img = new Image();
                    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg${attrs(root)}>${write(el.props.children)}</svg>`)}`;
                    await img.decode();
                    return img;
                };
                const ART = [
                    { size: 1 },   // the head
                    // the tools' logos in their own colour on clear vinyl, cut round them (the shell shows through)
                    { icon: 'react', shape: 'clear', fg: '#61dafb' },
                    { icon: 'typescript', shape: 'round', bg: '#3178c6', fg: '#ffffff' },   // (its square is the logo)
                    { icon: 'tailwind', shape: 'clear', fg: '#38bdf8' },
                    { icon: 'laravel', shape: 'clear', fg: '#f9322c' },
                    { icon: 'docker', shape: 'round', bg: '#6172ff', fg: '#101010' },   // (its own colours, on its blue)
                    { icon: 'postgresql', shape: 'clear', fg: '#336791' },
                    { icon: 'redis', shape: 'clear', fg: '#d82c20' },
                    { icon: 'rust', shape: 'clear', fg: '#1d1d1d' },
                    { icon: 'next', shape: 'clear', fg: '#111111' },
                    { icon: 'kubernetes', shape: 'clear', fg: '#326ce5' },
                    { icon: 'node', shape: 'clear', fg: '#5fa04e' },
                    { icon: 'swift', shape: 'clear', fg: '#f05138' },
                    { icon: 'rabbitmq', shape: 'clear', fg: '#ff6600' },
                    { icon: 'cloudflare', shape: 'clear', fg: '#f38020' },
                    { icon: 'ship', shape: 'circle', bg: '#ffc833', fg: '#1d1d1d', turn: Math.PI / 4 },   // Gravity Swinger, a Playdate game
                    { icon: 'itch', shape: 'clear', fg: '#fa5c5c' },
                    { icon: 'github', shape: 'clear', fg: '#1f2328' },
                    { text: ['AZ-900'], shape: 'badge', bg: '#0078d4', fg: '#ffffff' },
                    { text: ['ciao!'], shape: 'bubble', bg: '#ffd23f', fg: '#1d1d1d', edit: true },   // its words change on a double click
                ];
                const SIZES = { circle: 0.78, round: 0.74, clear: 0.8, badge: 0.82, bubble: 0.84 };
                const polygon = (g, n, r, at, dent = 1) => {
                    for (let j = 0; j < n; j++) {
                        const a = at + (j * 2 * Math.PI) / n, rr = j % 2 ? r * dent : r;
                        g[j ? 'lineTo' : 'moveTo'](S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr);
                    }
                    g.closePath();
                };
                const outlines = {
                    circle: g => g.arc(S / 2, S / 2, R, 0, 2 * Math.PI),
                    round: g => g.roundRect(m + 8, m + 8, 2 * R - 16, 2 * R - 16, S * 0.14),
                    badge: g => polygon(g, 32, R, 0, 0.9),
                    // (its tail wound as the bubble is: the other way, where they overlap they'd cancel out, a hole). Taller
                    // for more lines (`n`), upwards
                    bubble: (g, W, n = 1) => { g.roundRect(m, S * 0.68 - tall(n), W - 2 * m, tall(n), S * 0.2); g.moveTo(S * 0.3, S * 0.6); g.lineTo(S * 0.48, S * 0.66); g.lineTo(S * 0.24, S * 0.84); g.closePath(); },
                };
                // the speech bubble's room round its words, how wide it grows for longer ones (in squares: then they go on
                // the next line) and how tall for more lines (then they shrink)
                const PAD = S * 0.15, WIDEST = 2.2, meter = document.createElement('canvas').getContext('2d');
                const COS = Array.from({ length: 64 }, (_, k) => Math.cos((k * Math.PI) / 32)), SIN = COS.map((_, k) => Math.sin((k * Math.PI) / 32));
                const tall = n => S * Math.min(0.46 + 0.2 * (n - 1), 0.62);
                // the size its words are drawn at (`px`, or smaller, so the widest line fits in `room`), set on `g`
                const fit = (g, text, px, room) => {
                    g.font = `900 ${px}px ${fonts.body}`;
                    const wide = Math.max(...text.map(line => g.measureText(line).width));
                    if (wide > room) g.font = `900 ${(px = (px * room) / wide)}px ${fonts.body}`;
                    return px;
                };
                // what's typed in lines: at its line breaks, and where a line would be wider than the widest bubble (at a
                // space, else in the word); `starts`: where each line starts in it (for the caret)
                const wrap = str => {
                    meter.font = `900 ${S * 0.2}px ${fonts.body}`;
                    const room = S * WIDEST - 2 * PAD - 2 * m, lines = [], starts = [];
                    let from = 0;
                    for (const para of str.split('\n')) {
                        let a = 0;
                        for (let b = a + 2; b <= para.length; b++) {
                            if (meter.measureText(para.slice(a, b)).width <= room) continue;
                            const space = para.lastIndexOf(' ', b - 1), cut = space > a ? space : b - 1;
                            lines.push(para.slice(a, cut));
                            starts.push(from + a);
                            a = space > a ? space + 1 : b - 1;
                            b = a + 1;
                        }
                        lines.push(para.slice(a));
                        starts.push(from + a);
                        from += para.length + 1;
                    }
                    return Object.assign(lines, { starts });
                };
                const anisotropy = gl.capabilities.getMaxAnisotropy();
                return Promise.all(ART.map(async art => {
                    const clear = art.shape === 'clear', img = art.icon && await iconImage(art.icon, art.fg), ink = art.icon && !clear && await iconImage(art.icon, '#000');
                    // how wide its art is for these words (the bubble's grows with them), in pixels, S high
                    const wide = text => {
                        if (art.shape !== 'bubble') return S;
                        meter.font = `900 ${S * 0.2}px ${fonts.body}`;
                        const words = Math.max(...text.map(line => meter.measureText(line).width));
                        return Math.ceil(Math.min(S * WIDEST, Math.max(S, words + 2 * PAD + 2 * m)));
                    };
                    // its picture, with these words, W wide, `k` times as sharp (and, as they're typed, the selection or the caret:
                    // `mark`). `mask`: where it's foil (white) and where ink (black), on a holographic one
                    const draw = (text = art.text, W = S, { mark = null, mask = false, k = 1 } = {}) => {
                        if (!art.shape) return shot;
                        const paint = document.createElement('canvas');
                        paint.width = Math.round(W * k);
                        paint.height = S * k;
                        const g = paint.getContext('2d'), fg = mask ? '#000' : art.fg;
                        g.scale(k, k);
                        if (mask && !clear) { g.fillStyle = '#fff'; g.fillRect(0, 0, W, S); }
                        else if (art.bg && !mask) {
                            g.beginPath();
                            outlines[art.shape](g, W, text?.length);
                            g.fillStyle = art.bg;
                            g.fill();
                        }
                        if (img) {
                            const L = clear ? 2 * R : art.shape === 'round' ? R * 1.05 : R * 1.12;
                            g.translate(W / 2, S / 2);
                            g.rotate(art.turn ?? 0);
                            g.drawImage(mask && !clear ? ink : img, -L / 2, -L / 2, L, L);
                            g.setTransform(k, 0, 0, k, 0, 0);
                        }
                        if (text) {
                            // as big as fits across (and, in the bubble, down: its lines in its height)
                            const bubble = art.shape === 'bubble', n = text.length;
                            let px = fit(g, text, art.shape === 'badge' ? S * 0.17 : S * 0.2, W - 2 * m - (bubble ? 2 * PAD : PAD));
                            if (bubble && n * px * 1.1 > tall(n) - S * 0.1) g.font = `900 ${(px = (tall(n) - S * 0.1) / (n * 1.1))}px ${fonts.body}`;
                            const y0 = (bubble ? S * 0.68 - tall(n) / 2 : S / 2) - ((n - 1) * px * 0.55);
                            // a point in what's typed: its line, and how far along it that is
                            const starts = text.starts ?? [0];
                            const spot = i => { let j = 0; while (j < n - 1 && starts[j + 1] <= i) j++; return [j, Math.min(text[j].length, i - starts[j])]; };
                            const at = (j, i) => W / 2 - g.measureText(text[j]).width / 2 + g.measureText(text[j].slice(0, i)).width;
                            if (mark && mark.start !== mark.end) {
                                const [ja, ia] = spot(mark.start), [jb, ib] = spot(mark.end);
                                g.fillStyle = 'rgb(255 255 255 / 0.45)';
                                for (let j = ja; j <= jb; j++) {
                                    const a = at(j, j === ja ? ia : 0), b = at(j, j === jb ? ib : text[j].length);
                                    g.beginPath();
                                    g.roundRect(a - px * 0.06, y0 + j * px * 1.1 - px * 0.6, b - a + px * 0.12, px * 1.2, px * 0.2);
                                    g.fill();
                                }
                            }
                            g.fillStyle = fg;
                            g.textAlign = 'center';
                            g.textBaseline = 'middle';
                            text.forEach((line, j) => g.fillText(line, W / 2, y0 + j * px * 1.1));
                            if (mark && mark.start === mark.end && mark.blink) {
                                const [j, i] = spot(mark.start);
                                g.fillRect(at(j, i) + px * 0.02, y0 + j * px * 1.1 - px * 0.56, px * 0.07, px * 1.12);
                            }
                        }
                        if (mask && clear) {   // a clear one's foil is its logo
                            g.globalCompositeOperation = 'source-in';
                            g.fillStyle = '#fff';
                            g.fillRect(0, 0, W, S);
                        }
                        return paint;
                    };
                    // its outline, white (a border of the backing's white, or the clear vinyl round a logo, faint): its shape's path
                    // stroked round, or the art drawn all round itself
                    const outline = (g, paint, n) => {
                        const k = g.canvas.height / S, r = S * 0.04 * k;
                        if (outlines[art.shape]) {
                            g.setTransform(k, 0, 0, k, 0, 0);
                            g.beginPath();
                            outlines[art.shape](g, g.canvas.width / k, n);
                            g.fillStyle = g.strokeStyle = '#fff';
                            g.lineWidth = S * 0.08;
                            g.lineJoin = 'round';
                            g.fill();
                            g.stroke();
                            g.setTransform(1, 0, 0, 1, 0, 0);
                            return;
                        }
                        for (let a = 0; a < 32; a++) g.drawImage(paint, Math.cos((a * Math.PI) / 16) * r, Math.sin((a * Math.PI) / 16) * r);
                        g.globalCompositeOperation = 'source-in';
                        g.fillStyle = '#fff';
                        g.fillRect(0, 0, g.canvas.width, g.canvas.height);
                        g.globalCompositeOperation = 'source-over';
                    };
                    // its face (the border, a clear one's faint, then the art), its back (the backing paper's white, the same
                    // shape) and, on foil, where the foil shows
                    const face = (text, { mark = null, holo = false, k = 1 } = {}) => {
                        const W = wide(text ?? []), paint = draw(text, W, { mark, k });
                        const back = canvasTexture(THREE, paint.width, paint.height, g => outline(g, paint, text?.length));
                        const map = canvasTexture(THREE, paint.width, paint.height, g => {
                            g.globalAlpha = clear ? 0.14 : 1;
                            g.drawImage(back.image, 0, 0);
                            g.globalAlpha = 1;
                            g.drawImage(paint, 0, 0);
                        });
                        if (!art.shape) map.colorSpace = THREE.LinearSRGBColorSpace;   // the head's pixels are linear (a render target's)
                        map.anisotropy = back.anisotropy = anisotropy;
                        let mask = null;
                        if (holo && art.shape) {
                            const foil = draw(text, W, { mask: true, k });
                            mask = canvasTexture(THREE, foil.width, foil.height, g => g.drawImage(foil, 0, 0));
                            mask.colorSpace = THREE.NoColorSpace;
                        }
                        return { map, back, mask, ax: paint.width / paint.height };
                    };
                    // its shape, from its back: whether a point of it is sticker (u, v as the mesh's), how far it reaches from the
                    // middle (in its heights) in 64 directions (in its plane: x across, z down the picture; where a peel starts and
                    // ends), and points of it to feel what's under it: its middle and a little way round its edge (room round a
                    // button), then all over it. `ax`: how much wider than high it is
                    const shape = canvas => {
                        const W = canvas.width, H = canvas.height, ax = W / H, step = Math.max(2, Math.round((2 * H) / S));
                        const alpha = canvas.getContext('2d').getImageData(0, 0, W, H).data, reach = new Float32Array(64).fill(0);
                        for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
                            if (alpha[(y * W + x) * 4 + 3] < 128) continue;
                            const a = (x - W / 2) / H, c = y / H - 0.5;
                            for (let k = 0; k < 64; k++) { const r = a * COS[k] + c * SIN[k]; if (r > reach[k]) reach[k] = r; }
                        }
                        const solid = (u, v) => alpha[(Math.min(H - 1, Math.floor((1 - v) * H)) * W + Math.min(W - 1, Math.floor(u * W))) * 4 + 3] >= 128;
                        const samples = [[0, 0]], nx = Math.round(13 * ax);
                        for (const odd of [0, 4]) for (let k = odd; k < 64; k += 8) samples.push([COS[k] * reach[k] * 1.1, SIN[k] * reach[k] * 1.1]);
                        for (let y = 0; y < 13; y++) for (let x = 0; x < nx; x++) {
                            const px = Math.floor(((x + 0.5) / nx) * W), py = Math.floor(((y + 0.5) / 13) * H);
                            if (alpha[(py * W + px) * 4 + 3] >= 128) samples.push([(px - W / 2) / H, py / H - 0.5]);
                        }
                        return { ax, reach, solid, samples };
                    };
                    const plain = face(art.text, { holo: true });
                    // glossy, unlike the satin shell, and a little domed (resin coated): the lamp's highlight rolls over it as the
                    // console floats and turns. Its back is the backing paper's white (seen as a corner curls over); a clear one's
                    // is the logo seen through it. Its edge smoothed (alpha to coverage, with the canvases' multisampling).
                    // Holographic (any of them, now and then): foil under the ink (a clear one's logo is the foil; the head's photo
                    // gets a laminate), its rainbow sliding as it turns (`foil`)
                    const see = clear ? { transparent: true, alphaTest: 0.04 } : { alphaTest: 0.5, alphaToCoverage: true };
                    const gloss = { ...see, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, polygonOffset: true, polygonOffsetFactor: -2 };
                    const vinyl = new THREE.MeshPhysicalMaterial({ map: plain.map, ...gloss });
                    const holo = new THREE.MeshPhysicalMaterial({ map: plain.map, ...gloss, roughness: 0.14 });
                    foil(holo, plain.mask, clear ? 'clear' : plain.mask ? 'print' : 'laminate');
                    const backing = new THREE.MeshStandardMaterial({ map: clear ? plain.map : plain.back, ...see, roughness: 0.85, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: -2 });
                    // an editable one: its words, its face with others (new textures, as wide as they need), its shape then
                    const words = art.edit ? { text: art.text[0], face: (text, opts) => face(wrap(text), opts), shape, clear } : null;
                    return { width: STICKER * (art.size ?? SIZES[art.shape]), ...shape(plain.back.image), vinyl, holo, backing, words };
                }));
            })();
            // a grid, bent on the CPU as it peels; `flat` its points in widths (x across, z down the picture), the picture's top
            // towards -z (a Game Boy's top edge)
            const grid = new THREE.PlaneGeometry(1, 1, 24, 24).rotateX(-Math.PI / 2), flat = new Float32Array(grid.getAttribute('position').count * 2);
            for (let v = 0; v < flat.length / 2; v++) { flat[v * 2] = grid.getAttribute('position').getX(v); flat[v * 2 + 1] = grid.getAttribute('position').getZ(v); }
            const stickers = [];
            const makeSticker = (d, k, i, node, at, n, spin, layer = 0, holo = false) => {
                const geometry = grid.clone(), group = new THREE.Group(), front = new THREE.Mesh(geometry, holo ? d.holo : d.vinyl), rear = new THREE.Mesh(geometry, d.backing);
                const s = { d, w: d.width, k, i, node, at, n, spin, layer, holo, group, front, rear, geometry, state: 'on', f: 0, theta: 0, hover: 0, dirty: true, mix: 1, from: null, relief: null };
                front.userData.sticker = rear.userData.sticker = s;
                group.add(front, rear);
                stickers.push(s);
                return s;
            };
            // how far a sticker's shape reaches from its middle along a direction (radians, in its plane), in its widths
            const reachAt = (d, theta) => {
                const x = ((((theta / (2 * Math.PI)) % 1) + 1) % 1) * 64, k = Math.floor(x) % 64;
                return lerp(d.reach[k], d.reach[(k + 1) % 64], x - Math.floor(x));
            };
            // whether what's under a sticker is flat, from heights felt at its points ([height, over a screen]): the face's
            // height (as high as the highest point off the screen), or null if any of it is lower (a hole, round a button) or
            // higher over the screen; -Infinity when all of it is over the screen
            // a button, the d-pad, a switch or a wheel (a sticker never goes on one, even one nearly flush), or the print (the
            // speaker's holes, the lens' stripes)
            const knob = o => {
                if (o.material?.name === 'print') return true;
                for (; o; o = o.parent) if (/^(dpad|btn_|power|volume|contrast)/.test(o.name)) return true;
                return false;
            };
            const flush = (heights, unit = 1) => {
                const top = Math.max(-Infinity, ...heights.filter(([, glass]) => !glass).map(([h]) => h));
                return heights.some(([h, glass]) => (glass ? h > top + 0.005 * unit : h < top - 0.02 * unit)) && top > -Infinity ? null : top;
            };
            // stickers at random places on each Game Boy's front, apart: each one's middle and points
            // round its edge all on one flat face (over the screen, on the glass that isn't modelled: the face's height round
            // it), its middle not on the screen. Rays straight down onto the copy that's never moved (its frame is the model's:
            // front +y, top edge -z)
            {
                const box = new THREE.Box3(), origin = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
                const spot = (P, d, x, z, spin) => {
                    const c = Math.cos(spin), s = Math.sin(spin), hits = [];
                    const top = () => flush(hits.map(h => [h.h, h.object.name === 'screen']));
                    const fits = points => {
                        for (const [a, b] of points) {
                            const hit = P.ground(x + (a * c + b * s) * d.width, z + (b * c - a * s) * d.width);
                            if (!hit || knob(hit.object)) return false;
                            hits.push(hit);
                        }
                        const t = top();
                        return hits[0].object.name !== 'screen' && t !== null && t > -Infinity;
                    };
                    // a few points first (most tries fail there), then all over it: a button under any of it rules it out
                    if (!fits(d.samples.slice(0, 9)) || !fits(d.samples.slice(9))) return null;
                    const n = new THREE.Vector3();
                    for (const h of hits) if (h.object.name !== 'screen') n.add(h.normal.normalize());
                    n.normalize();
                    return n.y > 0.9 ? { at: new THREE.Vector3(x, top(), z), n } : null;
                };
                // the head on about a third of them (one at least), up to two others on each; the speech bubble (its words can
                // be changed) on one at least: the first one it fits on, the consoles taken in a random order
                const [face, ...others] = designs, gb = [], bubble = others.find(d => d.words);
                for (const R of ROWS) R?.twins.forEach((t, i) => t.P.name !== 'ds' && gb.push([R, t, i, Math.random() < 1 / 3, Math.random()]));
                if (gb.length && !gb.some(g => g[3])) gb[Math.floor(Math.random() * gb.length)][3] = true;
                let owed = !!bubble;
                for (const [R, t, i, head] of gb.sort((a, b) => a[4] - b[4])) {
                    const P = t.P;
                    P.pristine.updateMatrixWorld(true);
                    box.setFromObject(P.pristine);
                    P.ground ??= terrain(THREE, P.pristine, origin, X, Z, Y);
                    const pool = owed ? others.filter(d => d !== bubble) : others;
                    const extra = pool.map(d => [Math.random(), d]).sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, Math.floor(Math.random() * 3) - owed)).map(([, d]) => d);
                    const picks = [...(head ? [face] : []), ...(owed ? [bubble] : []), ...extra];
                    const placed = [];
                    for (const d of picks) {
                        const r = d.width / 2, spin = (Math.random() * 2 - 1) * 0.6;
                        let place = null;
                        for (let tries = 0; tries < 80 && !place; tries++) {
                            place = spot(P, d, lerp(box.min.x + r, box.max.x - r, Math.random()), lerp(box.min.z + r, box.max.z - r, Math.random()), spin);
                            if (place && placed.some(o => o.at.distanceTo(place.at) < (o.w + d.width) * 0.48)) place = null;
                        }
                        if (!place && d === face) place = { at: P.stickerAt.clone(), n: new THREE.Vector3(0, 1, 0) };
                        if (!place) continue;
                        const s = makeSticker(d, R.k, i, null, place.at, place.n, spin, placed.length, Math.random() < 0.2);   // holographic, one in five
                        placed.push(s);
                        t.twin.add(s.group);
                        if (d === bubble) owed = false;
                    }
                }
            }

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
            const newCard = (i, group, label) => ({
                i, group, label, shadow: makeShadow(cardScene), state: 'home', u: 0, face: 1, lift: 0, roll: 0,
                pos: new THREE.Vector3(0, -20, CARD_Z), vel: new THREE.Vector3(), home: new THREE.Vector3(), away: new THREE.Vector3(), offset: new THREE.Vector3(),
            });
            const anisotropy = pen.capabilities.getMaxAnisotropy();
            const dsCards = live.current.cardInfo.map((info, i) => {
                const map = cardFace(THREE, info, fonts, logos[i]);
                map.anisotropy = anisotropy;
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
                return newCard(i, group, label);
            });
            // a Game Boy's cartridges: the one from dmg.glb, stood up as a card is (label towards +z, contacts down) and centred,
            // in the job's plastic (its `cart`, else the DMG's grey), the job on its label
            const cartPlastic = new THREE.MeshPhysicalMaterial({ color: MODELS.dmg.cart, roughness: 0.6, roughnessMap: grain, bumpMap: grain, bumpScale: 0.1, clearcoat: 0.15, clearcoatRoughness: 0.6 });
            let cartSize = new THREE.Vector3(CARD_W, CARD_H, CARD_D), cartAspect = 1;
            const carts = cartSource ? (() => {
                const stood = new THREE.Group().add(cartSource);
                cartSource.position.set(0, 0, 0);
                cartSource.rotation.set(Math.PI / 2, 0, 0);   // lying on its back (label +y, contacts +z): label +z, contacts -y
                const box = new THREE.Box3().setFromObject(stood);
                cartSource.position.sub(box.getCenter(new THREE.Vector3()));
                cartSize = box.getSize(new THREE.Vector3());
                cartSource.traverse(o => {
                    if (!o.isMesh) return;
                    if (o.material.name === 'label') {
                        o.geometry.computeBoundingBox();
                        const s = o.geometry.boundingBox.getSize(new THREE.Vector3());
                        cartAspect = s.x / Math.max(s.y, s.z);
                    } else o.material = cartPlastic;
                });
                const cart = (i, colour, map) => {
                    const group = stood.clone(true), plastic = cartPlastic.clone();
                    plastic.color.set(colour);
                    map.anisotropy = anisotropy;
                    map.flipY = false;   // glTF's UVs: 0,0 at the top left
                    let label = null;
                    group.traverse(o => {
                        if (o.isMesh && o.material === cartPlastic) o.material = plastic;
                        if (o.isMesh && o.material.name === 'label') {
                            label = o;
                            o.material = new THREE.MeshPhysicalMaterial({ name: 'label', map, roughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4 });
                        }
                    });
                    group.visible = false;
                    cardScene.add(group);
                    return Object.assign(newCard(i, group, label), { plastic });
                };
                const jobs = live.current.cardInfo.map((info, i) => cart(i, info.cart ?? MODELS.dmg.cart, cardFace(THREE, info, fonts, logos[i], { brand: MODELS.dmg.brand, aspect: cartAspect })));
                // and two for games dropped on a screen, out of the work view's layout, waiting far off: each new game takes
                // the other one (relabelled), so it can go in as the last comes out
                const games = [0, 1].map(j => cart(jobs.length + j, MODELS.dmg.cart, gameFace(THREE, { title: '' }, fonts, { brand: MODELS.dmg.brand, aspect: cartAspect })));
                // out of sight above until a game is dropped: their home too (left at the origin, they'd float into the
                // middle of the console, and their shadows would cut through its face)
                for (const c of games) Object.assign(c, { game: true }).pos.copy(c.home.copy(c.away.set(0, 30, CARD_Z)));
                // and the camera, called in by its own view (`shooting`), its model loaded then (`fetchCamera`)
                const group = new THREE.Group();
                cardScene.add(group);
                return [...jobs, ...games, Object.assign(newCard(jobs.length + 2, group, null), { camera: true, ready: false })];
            })() : dsCards;
            // (`info`, `brand`: what their labels were drawn from: the page's jobs, in its language, and the console's name)
            const decks = {
                card: { cards: dsCards, w: CARD_W, h: CARD_H, info: live.current.cardInfo, brand: 'ds' },
                cart: { cards: carts, w: cartSize.x, h: cartSize.y, info: live.current.cardInfo, brand: 'dmg' },
            };
            for (const c of carts) c.shadow.visible = false;
            // the camera's model (public/camera.glb): its shaders and textures ready before it's seen. Without it (offline)
            // the camera works all the same, unseen
            let cameraAsked = false;
            const fetchCamera = async c => {
                cameraAsked = true;
                try {
                    const data = await fetch('/camera.glb').then(r => r.arrayBuffer());
                    const model = dressCamera(THREE, (await loader.parseAsync(data, '')).scene, { fonts, grain, occlude: occlude({ value: 1 }), anisotropy });
                    if (disposed) return;
                    // it stops with the ledge under its sticker on the slot's mouth, a cartridge's length in
                    model.position.y = cartSize.y / 2 + 0.02;
                    model.traverse(o => { for (const key of ['map', 'aoMap']) if (o.material?.[key]) for (const r of [gl, pen]) r.initTexture(o.material[key]); });
                    await Promise.all([gl.compileAsync(model, camera, cardScene), pen.compileAsync(model, camera, penScene)]);
                    c.group.add(model);
                    c.eye = model.getObjectByName('eye');
                } catch {}
                c.ready = true;
            };

            // the Game Boys' link cable (cable.js): dangling on its port's side while the pointer's there (`linkNear`), then from this console's
            // port to a neighbour's (`guestSide`: which one, 1 right, -1 left; `linkTurn` turns the port's side out)
            const cable = makeCable(THREE, { motion, dragZ: DRAG_Z, onIn: (guest, point, went) => (guest ? guestKick = went ? -1.5 : 1 : bump(point, went ? 1.2 : 0.5)) });
            cardScene.add(cable.group);
            const mouse = window.matchMedia('(pointer: fine)').matches;   // (with reduced motion too)
            let guestSide = 1, guestKick = 0, linkTurn = 0, linkTurnVel = 0, linkSaid = null, plugHover = null, linkNear = false;
            const guestOf = side => (((current + side) % ROWS[activeK].twins.length) + ROWS[activeK].twins.length) % ROWS[activeK].twins.length;
            // the camera's photos, on the wall behind (wall.js); `photoAct`: what a click on one's buttons does
            const wall = makeWall(THREE, { motion, halo: haloTexture, env, penScene, renderers: [gl, pen], anisotropy, font: fonts.body });
            let photoAct = null;
            const toPx = v => { v.project(camera); return new THREE.Vector2(((v.x + 1) / 2) * viewW, ((1 - v.y) / 2) * viewH); };
            const plugUnder = touch => cable.under(((ndc.x + 1) / 2) * viewW, ((1 - ndc.y) / 2) * viewH, toPx, touch);

            // the screens' DOM, adopted into the 3D layer and handed back on cleanup
            const homes = [topEl.parentNode, bottomEl.parentNode];
            bottomEl.style.userSelect = 'text';
            for (const element of [topEl, bottomEl]) {
                Object.assign(element.style, { opacity: '0', transition: 'opacity 100ms var(--ease)' });
                element.inert = true;
            }

            // the console in front: its kind (A, activeK), its colour (`current`); the cards it takes (`deck`)
            let A = null, activeK = -1, current = -1, deck = decks.card;
            // a card swap: `phase` close > tilt > out (the old card) > fly (the new one) > back; `bow` tips the console
            // towards `side`, `attend` leans it towards a card held near
            let phase = null, swapSide = 1, bow = 0, bowVel = 0, attend = 0, attendVel = 0, attendSide = 1, dealt = 0;
            let wanted = live.current.card, lastCard = wanted, slotted = -1, lastGame = null;
            const dropAt = new THREE.Vector2();
            let cardScale = 1, edgeW = 10, edgeH = 10, placed = false, hand = false;

            // where the cards rest: in two columns beside the open console, or (no room, phones) a hand of cards peeking
            // up from the bottom edge. Sized to the view at their depth; away (other views), out past the view's corner nearest
            // each (its side, for one level with the centre), where they come in from
            const layout = () => {
                const cards = deck.cards.filter(c => !c.game && !c.camera), cw = deck.w, ch = deck.h;
                // half the window at the cards' depth (on iOS the canvas runs on under the bars: only the window counts)
                const half = Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z - CARD_Z);
                edgeW = half * camera.aspect;
                edgeH = (half * viewSeen) / viewH;
                const n = cards.length, rows = Math.ceil(n / 2), room = edgeW - A.width / 2 - 0.15;
                cardScale = Math.min(1, room / (cw * 1.35), (edgeH * 2) / (rows * ch * 1.35));
                hand = cardScale < 0.65;
                if (!hand) {
                    cards.forEach((c, i) => {
                        const col = i % 2 ? 1 : -1, row = Math.floor(i / 2);
                        c.home.set(col * (A.width / 2 + 0.15 + room / 2), ((rows - 1) / 2 - row) * ch * cardScale * 1.35, CARD_Z);
                        c.roll = ((i % 3) - 1) * 0.07;
                    });
                } else {
                    // overlapping, each one a card's thickness and more in front of the last, so tilting as they come up
                    // they don't go through each other; moved along the line of sight, so they're seen where they'd be at CARD_Z
                    cardScale = Math.min(0.85, (edgeW * 2) / (n * cw * 0.85));
                    const eye = camera.position;
                    cards.forEach((c, i) => {
                        const t = n > 1 ? i / (n - 1) - 0.5 : 0, z = CARD_Z + i * 0.2, r = (eye.z - z) / (eye.z - CARD_Z);
                        const x = t * Math.min(edgeW * 1.4, n * cw * cardScale * 0.8), y = -edgeH + ch * cardScale * 0.12 - Math.abs(t) * 0.2;
                        c.home.set(x * r, eye.y + (y - eye.y) * r, z);
                        c.roll = -t * 0.35;
                    });
                }
                // the camera: alone on the right, or (no room) peeking up at the bottom right
                const eye = deck.cards.find(c => c.camera);
                if (eye) {
                    eye.size = hand ? 0.8 : Math.min(1.15, room / (cw * 1.2));
                    // (its middle is its cartridge's: the ball stands well above it, and behind: over the console, further in front,
                    // along the line of sight)
                    if (hand) {
                        const { y, z } = camera.position, r = (z - CARD_Z - 1.2) / (z - CARD_Z);
                        eye.home.set((edgeW - cw * 0.5) * r, y + (-edgeH - ch * 0.12 - y) * r, CARD_Z + 1.2);
                    }
                    else eye.home.set(A.width / 2 + 0.15 + room / 2, -0.6 * eye.size, CARD_Z);
                    eye.roll = hand ? 0.12 : -0.06;
                    cards.push(eye);
                }
                cards.forEach(c => c.away.set(c.home.x + Math.sign(c.home.x) * edgeW * 1.5, c.home.y + Math.sign(c.home.y) * edgeH * 1.5, c.home.z));
                if (!placed) cards.forEach(c => c.pos.copy(c.away));
                placed = true;
            };

            // viewW x viewH: the canvas; the window is the part of it `lift` px down, `viewSeen` px tall (all of it but on iOS).
            // px per model unit: each console's own (`fits`), and the one the camera has (`framed`), springing to the front
            // console's (the browsed row's while browsing)
            let viewW = 1, viewH = 1, viewSeen = 1, lift = 0, beside = 1, besideRoom = false, eyeY = 0, strip = 1;
            let framed = 0, frameK = 0, frameVel = 0;
            // with the camera in, a Game Boy is a ball and a half taller: further away and lower (`raise`, sprung), all in view
            let tall = false, raise = 0, raiseVel = 0;
            const TALL = 1.45, fitOf = name => (tall ? Math.min(fits[name], (viewSeen * 0.92) / (PARTS[name].openHeight + TALL)) : fits[name]);
            const fits = {}, rowFits = [];
            // each screen element takes its on-screen pixel size so text rasterises 1:1, and zooms its layout (320x240 on the DS,
            // 160x144 on a Game Boy) to fit
            const sizeScreens = () => {
                const [uw, uh] = A.ui, L = Math.round(fitOf(A.name) * A.sw);
                for (const [key, element] of [['bottom', bottomEl], ['top', topEl]]) {
                    const m = A.marks[key];
                    if (!m) continue;
                    Object.assign(element.style, { width: `${L}px`, height: `${Math.round((L * uh) / uw)}px` });
                    Object.assign(element.firstElementChild.style, { width: `${uw}px`, height: `${uh}px`, zoom: L / uw });
                    m.mark.scale.setScalar(A.sw / L);
                }
            };
            const frameAt = k => {
                framed = k;
                // the camera sees the whole canvas at k px per unit (at the device's depth), lowered or raised so the device
                // sits in the window's middle. Not a view offset: CSS3DRenderer stretches the screens by one that isn't uniform
                camera.aspect = viewW / viewH;
                camera.position.set(0, (eyeY = (lift + viewSeen / 2 - viewH / 2) / k + raise), viewH / (2 * k * Math.tan((camera.fov * Math.PI) / 360)));
                camera.updateProjectionMatrix();
                // /fireworks: the camera goes down this far (the window's height and more), so the console leaves at the top
                strip = (1.3 * viewSeen) / k;
                // the next colours either side: at the view's edges, cut off by them (half of each showing at most, clear
                // of the device); none without room for a good part of them (phones)
                const R = ROWS[activeK], D = R.width * k, peekW = PEEK * D, showing = Math.min(0.5 * peekW, viewW / 2 - D / 2 - GAP * D);
                beside = (viewW / 2 + peekW / 2 - showing) / (R.pitch * k);
                besideRoom = showing > Math.max(40, 0.25 * peekW);
                layout();
            };
            const resize = () => {
                if (edge) {
                    scrollTo(0, LIFT);
                    lift = scrollY;
                }
                const w = (viewW = el.clientWidth), h = (viewH = el.clientHeight), seen = (viewSeen = edge ? innerHeight : h);
                // the open device fits the height, the screen fits the width, and a narrow view still shows most of the device
                // (phones crop its sides). A Game Boy is thick: its front, nearer, looks bigger (more room round it)
                for (const P of Object.values(PARTS)) if (P) fits[P.name] = Math.min((seen * (P.lid ? 0.92 : 0.84)) / P.openHeight, (w * 0.96) / P.sw, w / (P.width * 0.9));
                // (a row being browsed: its consoles' least, so moving along it doesn't zoom)
                ROWS.forEach((R, k) => { if (R) rowFits[k] = Math.min(...R.twins.map(t => fits[t.P.name])); });
                // the consoles' spacing in a row (`pitch`, times `spacing`): a DS's width; a Game Boy's and a third more (standing,
                // they're narrow). And a ring longer than the view, browsing, with room to spare (the ones further out are set
                // back, so nearer the middle): a short one (7 Game Boys) fits in a wide view, and the one leaving at one end would
                // come in at the other, in sight
                ROWS.forEach((R, k) => {
                    if (R) R.pitch = Math.max(R.width * (specs[k].name === 'ds' ? 1 : 1.3), ((w / (rowFits[k] * SMALL) + 1.2 * R.width) * 1.15) / (R.twins.length * BROWSE));
                });
                for (const r of [gl, css, pen]) r.setSize(w, h);
                // the backdrop's pixels: about 240 rows to the view, whatever its size
                const rows = 240, cols = Math.round((rows * w) / h);
                bgTarget.setSize(cols, rows);
                bgUniforms.uSize.value.set(cols, rows);
                bgUniforms.uPixel.value = 1;
                sizeScreens();
                if (!frameK) frameK = fits[A.name];
                frameAt(frameK);
            };

            // stickers, on the console they're on: the front one's own model (over a screen that shows, its depth-only copy's,
            // drawn on the top canvas above the screen), else that colour's copy in its row. `at` and `n` in that model's frame
            // (or its lid's: `node`), turned `spin` about `n`, a hair above the face (and above the ones stuck there before)
            const UP = new THREE.Vector3(0, 1, 0), qSpin = new THREE.Quaternion(), inv = new THREE.Matrix4();
            const lidOf = t => (t.lid === undefined ? (t.lid = t.twin.getObjectByName('lid') ?? null) : t.lid);
            const holder = (s, top) => {
                if (s.k === activeK && s.i === current) return s.node === 'lid' ? (top ? A.ghostLid : A.lid) : top ? A.ghost : A.model;
                const t = ROWS[s.k].twins[s.i];
                return s.node === 'lid' ? lidOf(t) : t.twin;
            };
            const attach = (s, top = false) => { const h = holder(s, top); if (s.group.parent !== h) h.add(s.group); };
            const stand = s => {
                s.group.position.copy(s.at).addScaledVector(s.n, 0.0015 + 0.0005 * s.layer);
                s.group.quaternion.setFromUnitVectors(UP, s.n).multiply(qSpin.setFromAxisAngle(UP, s.spin));
                s.group.scale.setScalar(1);
            };
            stickers.forEach(stand);
            const shows = s => (s.k === activeK && s.i === current ? A.device.visible : ROWS[s.k].twins[s.i].group.visible);
            const span = (s, theta) => reachAt(s.d, theta) + reachAt(s.d, theta + Math.PI);
            // its grid bent along a fold: what's behind the line `f` in from its edge (widths; the edge the pull, `theta`, starts
            // from) comes off the face, curls round a cylinder (radius CURL) and goes on, straight, at `lift` from the face (peeled,
            // PEEL: pulled back over itself, its white back to you; laid down, LAY: held up on the side still to go); the rest lies
            // on it, domed (the dome easing off towards the fold)
            // Laid over a button, it's draped over it: `relief`, its points' heights over the face (in its heights, on the grid)
            const CURL = 0.09, PEEL = 0.85 * Math.PI, LAY = 0.3 * Math.PI, DOME = 0.06;
            const reliefAt = (r, a, c) => {
                const x = clamp((a + 0.5) * 24, 24), y = clamp((c + 0.5) * 24, 24), i = Math.min(23, Math.floor(x)), j = Math.min(23, Math.floor(y)), u = x - i, t = y - j;
                return lerp(lerp(r[j * 25 + i], r[j * 25 + i + 1], u), lerp(r[(j + 1) * 25 + i], r[(j + 1) * 25 + i + 1], u), t);
            };
            const bend = (s, out, f, theta, lift = PEEL) => {
                const dx = Math.cos(theta), dz = Math.sin(theta), line = f - reachAt(s.d, theta + Math.PI), arc = lift * CURL, ax = s.d.ax ?? 1, r = s.relief;
                for (let v = 0; v < flat.length / 2; v++) {
                    const a = flat[v * 2] * ax, c = flat[v * 2 + 1], w = a * dx + c * dz - line;
                    let x = a, y = DOME * Math.max(0, 1 - ((a / ax) ** 2 + c * c) * 4), z = c;
                    if (f > 0 && w < 0) {
                        const s = -w;
                        let along, h;
                        if (s <= arc) { along = -CURL * Math.sin(s / CURL); h = CURL * (1 - Math.cos(s / CURL)); }
                        else { along = -CURL * Math.sin(lift) - (s - arc) * Math.cos(lift); h = CURL * (1 - Math.cos(lift)) + (s - arc) * Math.sin(lift); }
                        x = a + (along - w) * dx;
                        z = c + (along - w) * dz;
                        y = h + (r ? reliefAt(r, (a - w * dx) / ax, c - w * dz) : 0);   // (from the fold, as high as it's draped there)
                    } else {
                        if (f > 0) y *= clamp(w / 0.12);
                        if (r) y += r[v];
                    }
                    out[v * 3] = x * s.w;
                    out[v * 3 + 1] = y * s.w;
                    out[v * 3 + 2] = z * s.w;
                }
            };
            // in hand: its sides curling back a little
            const droop = (s, out) => {
                for (let v = 0; v < flat.length / 2; v++) {
                    const a = flat[v * 2] * (s.d.ax ?? 1), c = flat[v * 2 + 1];
                    out[v * 3] = a * s.w;
                    out[v * 3 + 1] = -0.18 * a * a * s.w;
                    out[v * 3 + 2] = c * s.w;
                }
            };
            // from one place to another (the face to the hand, the hand to a face): where its points were (world), eased into
            // where they're going this frame
            const snapshot = s => {
                const at = s.geometry.getAttribute('position'), p = new THREE.Vector3();
                s.group.updateWorldMatrix(true, false);
                s.from = new Float32Array(at.count * 3);
                for (let v = 0; v < at.count; v++) p.fromBufferAttribute(at, v).applyMatrix4(s.group.matrixWorld).toArray(s.from, v * 3);
                s.mix = 0;
            };
            const blend = (s, out) => {
                const k = easeOut(s.mix), p = new THREE.Vector3();
                s.group.updateWorldMatrix(true, false);
                inv.copy(s.group.matrixWorld).invert();
                for (let v = 0; v < out.length / 3; v++) {
                    p.fromArray(s.from, v * 3);
                    if (s.fling) p.addScaledVector(s.fling, s.mix);
                    p.applyMatrix4(inv);
                    out[v * 3] = lerp(p.x, out[v * 3], k);
                    out[v * 3 + 1] = lerp(p.y, out[v * 3 + 1], k);
                    out[v * 3 + 2] = lerp(p.z, out[v * 3 + 2], k);
                }
            };

            // the console in front takes another colour (or is another console): shut, they all look alike, so it simply
            // takes the colour (and the screens). Each colour has its own card in it (`slots`): the consoles only trade
            // places, so the one this colour had is in at once, and the one in the colour it was stays with that console, in
            // the row
            const wear = (k, i) => {
                activeK = k;
                const P = ROWS[k].twins[i].P;
                if (P !== A) {
                    if (A) A.device.visible = A.shadow.visible = A.ghostDevice.visible = false;
                    const old = deck;
                    A = P;
                    deck = decks[A.style];
                    A.device.visible = A.shadow.visible = A.ghostDevice.visible = true;
                    objs.top.visible = !!A.marks.top;
                    if (old !== deck) {
                        for (const c of old.cards) {
                            Object.assign(c, { state: 'home', face: 1, u: 0 });
                            c.pos.copy(c.away);
                            c.vel.set(0, 0, 0);
                            c.group.visible = c.shadow.visible = false;
                        }
                        for (const c of deck.cards) c.shadow.visible = true;
                        slotted = wanted = lastCard = -1;
                        placed = false;
                    }
                    if (viewW > 1) { sizeScreens(); frameAt(framed); }
                }
                current = i;
                paint(A, A.materials, live.current.kinds[k].shells[i]);
                for (const st of stickers) if (st.state !== 'held') attach(st);
                const mine = live.current.slots?.[k]?.[i] ?? -1;
                if (mine !== slotted && !phase) {
                    if (slotted >= 0) {
                        const c = Object.assign(deck.cards[slotted], { state: 'home', face: 1, u: 0 });
                        c.pos.copy(c.away);
                        c.vel.set(0, 0, 0);
                    }
                    if (mine >= 0) Object.assign(deck.cards[mine], { state: 'in', face: 0, u: 1 });
                    slotted = wanted = lastCard = mine;
                    live.current.onSeated?.(mine);
                }
            };
            const dsRow = ROWS.findIndex((R, k) => R && specs[k].name === 'ds');
            const startK = ROWS[live.current.kind] ? live.current.kind : dsRow;
            wear(startK, live.current.picks?.[startK] ?? 0);
            // the front console's cards say its name and the jobs in the page's language: drawn again when the language
            // changes (the badge's "present") or it's the other Game Boy. One card a frame (`all`: at once), and its
            // texture sent to both canvases there and then: drawing one takes a few ms, and so does sending it, which
            // would otherwise wait for the frame it's first seen in
            const relabel = all => {
                const info = live.current.cardInfo, brand = A.style === 'cart' ? A.name : 'ds';
                if (deck.info !== info || deck.brand !== brand) Object.assign(deck, { info, brand, stale: deck.cards.filter(c => !c.game && !c.camera) });
                while (deck.stale?.length) {
                    const c = deck.stale.pop(), { material } = c.label, old = material.map;
                    material.map = cardFace(THREE, info[c.i], fonts, logos[c.i], A.style === 'cart' ? { brand: MODELS[A.name].brand, aspect: cartAspect } : {});
                    material.map.anisotropy = old.anisotropy;
                    material.map.flipY = old.flipY;
                    old.dispose();
                    for (const r of [gl, pen]) r.initTexture(material.map);
                    if (!all) break;
                }
            };
            relabel(true);

            const observer = new ResizeObserver(resize);
            observer.observe(el);
            if (edge) window.addEventListener('resize', resize);
            resize();

            // each row is a ring of its colours: a slot's place relative to the middle, the nearest way round; the slot of
            // colour i nearest to x; the colour at x
            const count = k => ROWS[k].twins.length;
            const around = (k, d) => d - count(k) * Math.round(d / count(k));
            const nearest = (k, i, x) => x + around(k, i - x);
            const colourAt = (k, x) => ((Math.round(x) % count(k)) + count(k)) % count(k);
            // each row springs to its console's colour (`offset`, a slot, unbounded) the short way round; the browsed one, to
            // where it's moved (`goal`)
            const rings = ROWS.map((R, k) => R && { offset: live.current.picks?.[k] ?? 0, vel: 0, goal: live.current.picks?.[k] ?? 0 });
            // the rows' heights: each one under the last by the two rows' shut heights and a gap; `row` (unbounded) the one in
            // the middle, springing to the browsed one (`browseRow`) or the front console's
            const rowY = [0];
            for (let k = 1; k < ROWS.length; k++) rowY[k] = rowY[k - 1] - (((ROWS[k - 1]?.shutHeight ?? 2) + (ROWS[k]?.shutHeight ?? 2)) / 2) * 1.3;
            const rowYAt = x => {
                const a = clamp(Math.floor(x), ROWS.length - 1), b = clamp(Math.ceil(x), ROWS.length - 1);
                return lerp(rowY[a], rowY[b], x - Math.floor(x));
            };
            const stepRow = (k, d) => { for (let r = k + d; r >= 0 && r < ROWS.length; r += d) if (ROWS[r]) return r; return k; };
            let row = activeK, rowVel = 0, browseRow = activeK;

            // the pointer, for picking what's under it
            const raycaster = new THREE.Raycaster();
            const ndc = new THREE.Vector2();
            const pointer = { inside: false };

            // cards in hand: `grab` is the one being dragged; `near` how close it is to the console (1: over it)
            const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -DRAG_Z);
            const at = new THREE.Vector3(), goal = new THREE.Vector3(), tmp = new THREE.Vector3();
            let grab = null, hovered = null, near = 0, swallow = false, cursor = '';
            // browsing: a drag in progress (`swipe`), the last wheel event
            let swipe = null, lastWheel = -1e9;
            let spacing = FAR, spacingVel = 0, zoom = 1, zoomVel = 0;
            const slotPx = () => spacing * ROWS[browseRow].pitch * zoom * framed;
            const cardUnder = () => {
                const cards = deck.cards;
                const hit = raycaster.intersectObjects(cards.filter(c => c.state === 'home' && !c.game).map(c => c.group), true)[0];
                let o = hit?.object;
                while (o && !cards.some(c => c.group === o)) o = o.parent;
                return o && { card: cards.find(c => c.group === o), point: hit.point };
            };

            // the sticker under the pointer (its shape, not the square it's cut from) and where on it (in its widths)
            const stickerUnder = () => {
                const fronts = stickers.filter(s => (s.state === 'on' || s.state === 'back' || s.state === 'land') && shows(s)).map(s => s.front);
                for (const h of raycaster.intersectObjects(fronts, false)) {
                    const s = h.object.userData.sticker;
                    if (!s.d.solid(h.uv.x, h.uv.y)) continue;
                    const p = s.group.worldToLocal(h.point.clone());
                    return { s, a: p.x / s.w, c: p.z / s.w, point: h.point };
                }
                return null;
            };
            // one in hand (`peeling`: still on its face, then off it), and the one pointed at
            let peeling = null, stickerHover = null;
            const holdAt = new THREE.Vector3(), facePlane = new THREE.Plane();
            const startPeel = (u, e) => {
                const s = u.s;
                s.home = { k: s.k, i: s.i, node: s.node, at: s.at.clone(), n: s.n.clone(), spin: s.spin, layer: s.layer, relief: s.relief };
                s.state = 'peel';
                peeling = { s, x: e.clientX, y: e.clientY, moved: 0, a: u.a, c: u.c, point: u.point.clone(), id: e.pointerId, cx: e.clientX, cy: e.clientY, touch: e.pointerType === 'touch' };
            };
            // turned by `by` (radians, clockwise in the view; its spin goes the other way): the one in hand (eased to it in
            // the tick), one on a face where it lies (placed again in the tick). The first time one's in hand, a word under
            // it says how, until one's been turned
            let twist = null, turned = false, hintShown = 0;
            const spinBy = (s, by) => {
                turned = true;
                if (s.state === 'held') s.twist -= by;
                else { s.aim = (s.aim ?? s.spin) - by; s.turning = true; }
            };
            // the wheel turns the one in hand, or the one pointed at (browsing, the wheel is the carousel's); a mouse's notch
            // is about 17 degrees
            const onTurn = e => {
                const s = stickers.find(o => o.state === 'held') ?? (!live.current.browsing && stickerHover?.s);
                if ((!s && !onVol) || editing) return;
                e.preventDefault();
                e.stopPropagation();
                const d = within((Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 33 : 1), 120);
                // (and the volume, pointed at: a notch is about a tenth, down quieter)
                if (!s) return setVol(vol - d * 0.001);
                spinBy(s, d * 0.003);
            };
            // (on a touch screen, a sticker in hand isn't a page to pinch)
            const noPinch = e => { if (peeling || cable.held || wall.held) e.preventDefault(); };
            // all of it off: it goes to the hand (the top canvas, in front of everything), its size as it was
            const toHand = s => {
                snapshot(s);
                s.tilt = s.twist = wrap(s.spin - upright(s.n, s.group.parent.getWorldQuaternion(new THREE.Quaternion())));
                s.aim = null;
                s.size = s.group.getWorldScale(tmp).x;
                s.pos = s.group.getWorldPosition(new THREE.Vector3());
                s.vel = new THREE.Vector3();
                s.roll = 0;
                s.state = 'held';
                penScene.add(s.group);
                if (hint.current && !turned) {
                    const it = document.documentElement.lang === 'it';
                    hint.current.textContent = peeling?.touch ? (it ? 'Due dita per ruotarlo' : 'Two fingers to turn it') : it ? 'Rotella per ruotarlo' : 'Scroll to turn it';
                }
            };
            // the turn about its normal `nL` (in the frame of a console turned `turn`) that has its picture's top up the view
            const upright = (nL, turn) => {
                const img = new THREE.Vector3(0, 0, -1).applyQuaternion(qSpin.setFromUnitVectors(UP, nL));
                const upL = UP.clone().applyQuaternion(turn.clone().invert());
                upL.addScaledVector(nL, -upL.dot(nL));
                return upL.lengthSq() > 1e-6 ? Math.atan2(tmp.crossVectors(img, upL.normalize()).dot(nL), img.dot(upL)) : 0;
            };
            const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
            // turning one, it stops at straight (and at each quarter turn) for a few degrees: a detent
            const detent = a => { const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); return Math.abs(a - q) < 0.07 ? q : a; };
            // where one let go would stick: the face of a console under the pointer, facing you, stood up as you held it,
            // tilted as it was (or turned `keep`), all of it on the face (over a screen, on its glass: as high as the face round it; over a button,
            // draped over it); on top of the ones already there
            const landing = (st, keep = null) => {
                const groups = [A.device];
                for (const R of ROWS) if (R) for (const t of R.twins) if (t.group.visible) groups.push(t.group);
                const hit = raycaster.intersectObjects(groups, true).find(h => !h.object.userData.sticker);
                if (!hit) return null;
                let k = activeK, i = current, root = A.model, lid = A.lid, group = A.device;
                for (const R of ROWS) {
                    const j = R ? R.twins.findIndex(t => t.group.getObjectById(hit.object.id)) : -1;
                    if (j >= 0) { k = R.k; i = j; root = R.twins[j].twin; lid = lidOf(R.twins[j]); group = R.twins[j].group; break; }
                }
                const onLid = !!lid?.getObjectById(hit.object.id), node = onLid ? lid : root;
                // the face's normal: the triangle's, put square on the console's own axis it's near (a button's rounded top, the
                // side of a groove would tilt it)
                const turn = node.getWorldQuaternion(new THREE.Quaternion());
                const nL = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).applyQuaternion(turn.clone().invert());
                const axis = ['x', 'y', 'z'].reduce((a, b) => (Math.abs(nL[b]) > Math.abs(nL[a]) ? b : a));
                if (Math.abs(nL[axis]) > 0.75) { const sign = Math.sign(nL[axis]); nL.set(0, 0, 0)[axis] = sign; }
                const n = nL.clone().applyQuaternion(turn), view = new THREE.Vector3().subVectors(camera.position, hit.point).normalize();
                if (n.dot(view) < 0.35) {   // (a hole's side: the console's face that's towards you)
                    const faces = [UP, new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
                    nL.copy(faces.reduce((p, q) => (q.clone().applyQuaternion(turn).dot(view) > p.clone().applyQuaternion(turn).dot(view) ? q : p)));
                    n.copy(nL).applyQuaternion(turn);
                    if (n.dot(view) < 0.35) return null;
                }
                // its frame there: its picture's top as it was held (the view's up, turned by how it swung and its tilt)
                const spin = keep ?? upright(nL, turn) + st.roll + (st.tilt ?? 0);
                const q = turn.multiply(qSpin.setFromUnitVectors(UP, nL)).multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
                const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q), az = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
                const scale = node.getWorldScale(tmp).x;
                const screen = o => /(^| )screen/.test(`${o.name} ${o.parent?.name ?? ''}`);
                // (rays down onto the face from a little above it, a few hundred of them: the console's triangles sorted once)
                const ground = terrain(THREE, group, hit.point, ax, az, n, 3.2 * st.w * scale), feel = (a, b) => ground(a * st.w * scale, b * st.w * scale, 0.3 * scale);
                const heights = [];
                for (const [a, b] of st.d.samples) {
                    const h = feel(a, b);
                    if (!h) return null;   // off the console's edge
                    heights.push([h.h, screen(h.object), knob(h.object)]);
                }
                // the face: as high as the highest of it that's on neither a button nor a screen. Much lower at its edge: a recess
                // (round the d-pad) or holes (the speaker's), which it bridges, if there's still console a little further out;
                // else it's off the console's edge
                const shell = heights.filter(([, glass, button]) => !glass && !button);
                let top = shell.length ? Math.max(...shell.map(([h]) => h)) : -Infinity;
                for (let j = 1; j <= 16; j++) {
                    const [h, glass, button] = heights[j], [a, b] = st.d.samples[j];
                    if (glass || button || h >= top - 0.1 * scale) continue;
                    const far = feel(a * 1.6, b * 1.6);
                    if (!far) return null;
                }
                // all of it over a screen: its glass is as high as the face round the screen, looked for further out
                for (let ring = 1; ring <= 6 && top === -Infinity; ring++) for (let j = 0; j < 8; j++) {
                    const theta = (j * Math.PI) / 4, r = 0.5 + ring * 0.4, h = feel(Math.cos(theta) * r, Math.sin(theta) * r);
                    if (h && !screen(h.object) && !knob(h.object)) top = Math.max(top, h.h);
                }
                if (top === -Infinity || heights.some(([h, glass]) => glass && h > top + 0.005 * scale)) return null;
                // over a button or a recess: draped, how high (or low) felt on a 13 x 13 grid over its rectangle (a screen's glass
                // as high as the face), each point no lower than any other less a slope: a sheet goes from a button's top down
                // to the face round it, over a recess it sags into it, and it doesn't hug a side or go down a hole; then spread
                // over the mesh's grid
                let relief = null;
                if (heights.some(([h, glass]) => !glass && Math.abs(h - top) > 0.004 * scale)) {
                    const N = 13, wide = st.d.ax ?? 1, raw = new Float32Array(N * N), tent = new Float32Array(N * N);
                    for (let j = 0; j < N; j++) for (let q = 0; q < N; q++) {
                        const h = feel((q / (N - 1) - 0.5) * wide, j / (N - 1) - 0.5);
                        raw[j * N + q] = h && !screen(h.object) ? Math.max(-0.1 * scale, h.h - top) / (st.w * scale) : 0;
                    }
                    for (let j = 0; j < N; j++) for (let q = 0; q < N; q++) {
                        let most = -Infinity;
                        for (let jj = 0; jj < N; jj++) for (let qq = 0; qq < N; qq++) {
                            most = Math.max(most, raw[jj * N + qq] - 0.9 * Math.hypot(((qq - q) / (N - 1)) * wide, (jj - j) / (N - 1)));
                        }
                        tent[j * N + q] = most;
                    }
                    relief = new Float32Array(25 * 25);
                    for (let j = 0; j < 25; j++) for (let q = 0; q < 25; q++) {
                        const x = (q / 24) * (N - 1), y = (j / 24) * (N - 1), x0 = Math.min(N - 2, Math.floor(x)), y0 = Math.min(N - 2, Math.floor(y)), u = x - x0, t = y - y0;
                        relief[j * 25 + q] = lerp(lerp(tent[y0 * N + x0], tent[y0 * N + x0 + 1], u), lerp(tent[(y0 + 1) * N + x0], tent[(y0 + 1) * N + x0 + 1], u), t);
                    }
                }
                const at = node.worldToLocal(hit.point.clone().addScaledVector(n, top));
                const layer = 1 + Math.max(0, ...stickers.filter(o => o !== st && o.state === 'on' && o.k === k && o.i === i).map(o => o.layer));
                return { k, i, node: onLid ? 'lid' : null, at, n: nL, spin, layer, relief };
            };
            // it lays down at `to` (a place, as `landing` gives it) from its top edge
            const lay = (s, to) => {
                snapshot(s);
                s.fling = null;
                s.aim = null;
                Object.assign(s, to);
                s.state = 'land';
                s.u = motion ? 0 : 1;
                s.theta = -Math.PI / 2;
                s.span = span(s, s.theta) + 0.05;
                attach(s);
                stand(s);
            };
            // let go: on a face it lays down there; anywhere else it goes back where it was
            const letGo = s => {
                raycaster.setFromCamera(ndc, camera);
                lay(s, landing(s) ?? s.home);
                // it carries on the way it was thrown a moment before it turns to its place
                if (motion) s.fling = s.vel.clone().multiplyScalar(0.3).clampLength(0, 0.4);
            };
            // the speech bubble, tapped twice: it comes off to the middle of the view, big, facing you, the rest blurred behind
            // it, and what's typed goes on it as it's typed (a field no one sees has the keys; the bubble grows wider for longer
            // words). Enter, or a tap anywhere, puts it back where it was with them (draped there again, as wide as it is now);
            // Esc with the old ones
            // a file drawn to a Game Boy: a beam from its screen to the pointer, as if it's pulling it in (a 2D canvas between
            // the room's and the screens, so it comes out from behind the screen): a soft cone in the menu's colour narrowing to
            // the file, a bright core, rings running along it into the console; up and down with the pull
            const beam = document.createElement('canvas');
            beam.setAttribute('aria-hidden', 'true');
            Object.assign(beam.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', visibility: 'hidden' });
            el.insertBefore(beam, css.domElement);
            const ray = beam.getContext('2d'), beamTo = { x: 0, y: 0 };
            let beamOn = 0, tint = null;
            const fades = new WeakMap();   // each carousel name's opacity, eased
            const drawBeam = (now, sx, sy, half) => {
                const r = Math.min(devicePixelRatio, 1.5), W = Math.round(viewW * r), H = Math.round(viewH * r);
                if (beam.width !== W || beam.height !== H) Object.assign(beam, { width: W, height: H });
                beam.style.visibility = 'visible';
                ray.setTransform(r, 0, 0, r, 0, 0);
                ray.globalCompositeOperation = 'source-over';
                ray.clearRect(0, 0, viewW, viewH);
                if (!tint) {   // the menu's colour as it is now, as rgb with an alpha
                    ray.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ds-accent').trim() || '#4aa8ff';
                    const [R, G, B] = [1, 3, 5].map(i => parseInt(ray.fillStyle.slice(i, i + 2), 16));
                    tint = a => `rgb(${R} ${G} ${B} / ${a})`;
                }
                const { x: px, y: py } = beamTo, dx = sx - px, dy = sy - py, len = Math.hypot(dx, dy);
                if (len < 1) return;
                const nx = -dy / len, ny = dx / len, tip = 10, a = easeOut(beamOn);
                ray.globalCompositeOperation = 'lighter';
                // the cone, three times narrower each time (its edges soft, its middle brighter)
                for (const k of [1, 0.65, 0.35]) {
                    const fade = ray.createLinearGradient(px, py, sx, sy);
                    fade.addColorStop(0, tint(0.2 * a));
                    fade.addColorStop(1, tint(0.05 * a));
                    ray.fillStyle = fade;
                    ray.beginPath();
                    ray.moveTo(px + nx * tip * k, py + ny * tip * k);
                    ray.lineTo(sx + nx * half * k, sy + ny * half * k);
                    ray.lineTo(sx - nx * half * k, sy - ny * half * k);
                    ray.lineTo(px - nx * tip * k, py - ny * tip * k);
                    ray.fill();
                }
                const core = ray.createLinearGradient(px, py, sx, sy);
                core.addColorStop(0, `rgb(255 255 255 / ${0.7 * a})`);
                core.addColorStop(1, `rgb(255 255 255 / ${0.12 * a})`);
                ray.strokeStyle = core;
                ray.lineWidth = 2;
                ray.beginPath();
                ray.moveTo(px, py);
                ray.lineTo(sx, sy);
                ray.stroke();
                // rings seen edge on, from the file into the console
                for (let i = 0; i < 5; i++) {
                    const t = (i / 5 + (motion ? now / 900 : 0)) % 1, w = tip + (half - tip) * t;
                    ray.strokeStyle = tint(0.85 * a * Math.sin(Math.PI * t));
                    ray.lineWidth = 1.5 + 1.5 * t;
                    ray.beginPath();
                    ray.ellipse(px + dx * t, py + dy * t, Math.max(1, w * 0.2), w, Math.atan2(dy, dx), 0, Math.PI * 2);
                    ray.stroke();
                }
                // and a glow on the file
                const glow = ray.createRadialGradient(px, py, 0, px, py, 30);
                glow.addColorStop(0, `rgb(255 255 255 / ${0.55 * a})`);
                glow.addColorStop(0.4, tint(0.3 * a));
                glow.addColorStop(1, tint(0));
                ray.fillStyle = glow;
                ray.fillRect(px - 30, py - 30, 60, 60);
            };
            const veil = document.createElement('div');
            veil.setAttribute('aria-hidden', 'true');
            Object.assign(veil.style, {
                position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none', opacity: '0', transition: motion ? 'opacity 300ms var(--ease)' : 'none',
                background: 'rgb(24 28 36 / 0.16)', backdropFilter: 'blur(8px)', webkitBackdropFilter: 'blur(8px)',
            });
            el.insertBefore(veil, pen.domElement);
            let editing = null, lastTap = null;
            // its face with these words (new textures for it alone, as wide as they need, sharp enough to be seen big) and the
            // mesh as wide
            const paintWords = (s, text, mark) => {
                const { map, back, mask, ax } = s.d.words.face(text, { mark, holo: s.holo, k: 3 });
                s.own?.forEach(t => t.dispose());
                s.own = [map, back, mask].filter(Boolean);
                s.front.material.map = map;
                if (mask) s.front.material.foil.mask.value = mask;
                s.rear.material.map = s.d.words.clear ? map : back;
                s.d = { ...s.d, ax };
                s.cut = back.image;
            };
            const edit = s => {
                const was = s.text ?? s.d.words.text, field = document.createElement('textarea');
                Object.assign(field, { value: was, maxLength: 60, spellcheck: false, autocomplete: 'off', enterKeyHint: 'done' });
                field.setAttribute('aria-label', document.documentElement.lang === 'it' ? 'Le parole del fumetto' : "The speech bubble's words");
                Object.assign(field.style, { position: 'fixed', left: '50%', top: '40%', width: '1px', height: '1px', padding: '0', border: '0', opacity: '0', fontSize: '16px', pointerEvents: 'none' });
                document.body.append(field);
                field.focus({ preventScroll: true });
                field.select();
                if (s.front.material === s.d.vinyl || s.front.material === s.d.holo) {
                    s.front.material = s.front.material.clone();
                    if (s.holo) foil(s.front.material, s.d.holo.foil.mask.value, s.d.holo.foil.kind);
                    s.rear.material = s.d.backing.clone();
                }
                s.home = { k: s.k, i: s.i, node: s.node, at: s.at.clone(), n: s.n.clone(), spin: s.spin, layer: s.layer, relief: s.relief };
                toHand(s);
                s.state = 'edit';
                s.f = 0;
                s.relief = null;
                // the window's middle, a little above (a phone's keyboard comes up), where a card's held; half the view's height
                const ray = new THREE.Raycaster();
                ray.setFromCamera(new THREE.Vector2(innerWidth / viewW - 1, -((innerHeight * 0.4 + (edge ? scrollY : 0)) / viewH) * 2 + 1), camera);
                s.goal = ray.ray.intersectPlane(dragPlane, new THREE.Vector3()) ?? s.pos.clone();
                const perPx = (2 * camera.position.distanceTo(s.goal) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewH;
                s.goalSize = (Math.min(innerHeight * 0.5, innerWidth * 0.4) * perPx) / s.w;
                veil.style.display = '';
                veil.style.transitionDuration = '300ms';
                requestAnimationFrame(() => editing?.s === s && (veil.style.opacity = '1'));
                const done = keep => {
                    if (editing?.field !== field) return;
                    editing = null;
                    field.remove();
                    veil.style.transitionDuration = '200ms';
                    veil.style.opacity = '0';
                    setTimeout(() => !editing && (veil.style.display = 'none'), motion ? 220 : 0);
                    const text = (keep && field.value.trim()) || was;
                    paintWords(s, text, null);
                    s.text = text;
                    s.d = { ...s.d, ...s.d.words.shape(s.cut) };
                    const p = holder(s).localToWorld(s.home.at.clone());
                    raycaster.set(camera.position, p.sub(camera.position).normalize());
                    s.roll = 0;
                    const to = landing(s, s.home.spin);
                    lay(s, to && to.k === s.home.k && to.i === s.home.i ? to : s.home);
                };
                field.addEventListener('keydown', e => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); }   // (Shift+Enter: a new line)
                    if (e.key === 'Escape') done(false);
                });
                field.addEventListener('blur', () => done(true));
                editing = { s, field, done, key: '', since: performance.now() };
            };
            const endPeel = () => {
                const { s, moved, point } = peeling;
                peeling = twist = null;
                if (s.state === 'held') return letGo(s);
                s.state = 'back';
                if (moved >= 6) return;
                // twice, on the speech bubble: its words
                const t = performance.now();
                if (s.d.words && lastTap?.s === s && t - lastTap.t < 450) { lastTap = null; return edit(s); }
                lastTap = { s, t };
                // a tap: what a tap there does (browsing, it picks that console; beside the front one, it starts browsing;
                // on the front one, it knocks it, and shut, opens it)
                const L = live.current;
                if (L.browsing) return L.onPickShell?.(s.k, s.i);
                if (s.k !== activeK || s.i !== current) { startAt = nearest(activeK, s.i, rings[activeK].offset); return L.onBrowse?.(activeK, s.i); }
                bump(point, 0.6);
                if (!L.open) L.onToggle?.();
            };


            const setNdc = e => ndc.set((e.clientX / viewW) * 2 - 1, -((e.clientY + (edge ? scrollY : 0)) / viewH) * 2 + 1);
            const onMove = e => {
                if (volDrag) { setVol(volDrag.v + (volDrag.y - e.clientY) / 160); setNdc(e); return; }
                if (twist && e.pointerId === twist.id) {
                    const a = Math.atan2(e.clientY - peeling.cy, e.clientX - peeling.cx);
                    spinBy(peeling.s, wrap(a - twist.a));
                    twist.a = a;
                    return;
                }
                if (peeling && e.pointerId === peeling.id) { peeling.cx = e.clientX; peeling.cy = e.clientY; }
                if (swipe) {
                    const t = performance.now(), step = (swipe.lastX - e.clientX) / slotPx(), ring = rings[browseRow];
                    ring.vel = lerp(ring.vel, step / Math.max(0.008, (t - swipe.lastT) / 1000), 0.5);
                    swipe.raw += step;
                    ring.offset = swipe.raw;
                    swipe.moved = Math.max(swipe.moved, Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y));
                    swipe.dy = e.clientY - swipe.y;
                    swipe.dx = e.clientX - swipe.x;
                    swipe.lastX = e.clientX;
                    swipe.lastT = t;
                }
                if (peeling) peeling.moved = Math.max(peeling.moved, Math.hypot(e.clientX - peeling.x, e.clientY - peeling.y));
                wall.move(e);
                if (grab || peeling || cable.held || wall.held || e.pointerType !== 'touch') setNdc(e);
                if (e.pointerType !== 'touch') pointer.inside = true;
            };
            // which console is under the pointer: its row and colour
            const consoleUnder = () => {
                const groups = [A.device];
                for (const R of ROWS) if (R) for (const t of R.twins) if (t.group.visible) groups.push(t.group);
                const hit = raycaster.intersectObjects(groups, true)[0];
                if (!hit) return null;
                for (const R of ROWS) {
                    const i = R ? R.twins.findIndex(t => t.group.getObjectById(hit.object.id)) : -1;
                    if (i >= 0) return { k: R.k, i };
                }
                return { k: activeK, i: current };
            };
            // which of the colours beside the open one is under the pointer
            const twinUnder = () => {
                const twins = ROWS[activeK].twins, hit = raycaster.intersectObjects(twins.filter(t => t.group.visible).map(t => t.group), true)[0];
                return hit ? twins.findIndex(t => t.group.getObjectById(hit.object.id)) : -1;
            };
            const onLeave = () => { pointer.inside = false; };
            // capture phase: a card on top of the screens takes the press before the DOM under it
            let startAt = null, peek = 0, onSwitch = false;
            const onDown = e => {
                swallow = false;
                if (!raf) return;   // (not drawing yet)
                if (editing) {   // a tap anywhere puts the bubble back
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;
                    return editing.done(true);
                }
                // a plug of the link cable
                if (cable.out && !peeling && !grab && !cable.held && (e.target === gl.domElement || topEl.contains(e.target) || bottomEl.contains(e.target))) {
                    setNdc(e);
                    const plug = plugUnder(e.pointerType === 'touch');
                    if (plug) {
                        e.preventDefault();
                        e.stopPropagation();
                        swallow = true;
                        raycaster.setFromCamera(ndc, camera);
                        return cable.grab(plug, e.pointerId, raycaster.ray.intersectPlane(dragPlane, at) ?? at);
                    }
                }
                // on the volume: a drag up and down sets it
                if (onVol && !peeling) {
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;
                    volDrag = { y: e.clientY, v: vol };
                    return;
                }
                // a second finger on the one in hand turns it (`twist`: the angle from the first finger to it)
                if (peeling && e.pointerId !== peeling.id) {
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;
                    if (peeling.s.state === 'peel') toHand(peeling.s);
                    twist = { id: e.pointerId, a: Math.atan2(e.clientY - peeling.cy, e.clientX - peeling.cx) };
                    return;
                }
                setNdc(e);
                raycaster.setFromCamera(ndc, camera);
                // browsing, the whole view is the carousel's handle
                if (live.current.browsing) {
                    if (e.target !== gl.domElement) return;
                    const sticker = stickerUnder();
                    if (sticker) return startPeel(sticker, e);
                    swipe = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, lastX: e.clientX, lastT: performance.now(), raw: rings[browseRow].offset, moved: 0, at: consoleUnder() };
                    rings[browseRow].vel = 0;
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
                // a sticker: it peels (the screens' too: one stuck over a screen is drawn above it)
                const sticker = (e.target === gl.domElement || topEl.contains(e.target) || bottomEl.contains(e.target)) && stickerUnder();
                if (sticker) {
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;
                    return startPeel(sticker, e);
                }
                // a photo on the wall: its buttons, or it's picked up
                const onScreens = topEl.contains(e.target) || bottomEl.contains(e.target);
                if (e.target === gl.domElement || onScreens) wall.point(raycaster, () => onScreens || consoleUnder());
                if ((e.target === gl.domElement || onScreens) && wall.down(raycaster, e)) {
                    e.preventDefault();
                    e.stopPropagation();
                    swallow = true;
                    return;
                }
                if (topEl.contains(e.target) || bottomEl.contains(e.target)) {
                    const glass = raycaster.intersectObject(A.model, true)[0];
                    if (glass) { bump(glass.point, 0.6); tapped = performance.now(); }
                    return;
                }
                if (e.target !== gl.domElement) return;
                // a console beside it: the carousel, starting there
                const other = peek > 0.5 ? twinUnder() : -1;
                if (other >= 0) {
                    startAt = nearest(activeK, other, rings[activeK].offset);
                    return live.current.onBrowse?.(activeK, other);
                }
                if (onSwitch && live.current.open) return live.current.onToggle?.();   // (the page slides the switch)
                const hit = raycaster.intersectObjects([...A.pressable, ...A.toggles], true)[0];
                if (!hit) {
                    const body = raycaster.intersectObject(A.model, true)[0];
                    if (body) bump(body.point, 0.6);
                    // (a finger doesn't hover: a tap beside the console, on its port's side, calls the link cable)
                    else if (e.pointerType === 'touch' && live.current.open && ndc.x * (PORTS[A.name]?.side ?? 0) > 0.1) cable.call(performance.now());
                }
                if (!live.current.open) return live.current.onToggle?.(); // shut: a click anywhere opens it
                if (!hit) return;
                let o = hit.object;
                while (!A.toggles.includes(o) && !A.pressable.includes(o)) o = o.parent;
                if (A.toggles.includes(o)) return live.current.onToggle?.();
                // the d-pad's arm is the side of its centre that was hit (up is towards the hinge, the top edge: -z)
                const hitAt = o.worldToLocal(hit.point.clone());
                const dir = Math.abs(hitAt.x) > Math.abs(hitAt.z) ? (hitAt.x < 0 ? 'left' : 'right') : (hitAt.z < 0 ? 'up' : 'down');
                press(o, dir);
                live.current.onButton?.(o.name, dir);
            };
            const onUp = e => {
                if (volDrag) { volDrag = null; return; }
                if (cable.held) { if (e.pointerId === cable.held.id) cable.drop(); return; }
                photoAct = wall.up();
                if (twist && e?.pointerId === twist.id) { twist = null; return; }
                if (peeling) return endPeel();
                if (swipe) {
                    const done = swipe, ring = rings[browseRow];
                    swipe = null;
                    // a tap picks the console under it; a drag up or down goes to the next row; across, it lets go with its
                    // speed and settles on the nearest
                    if (done.moved < 8 && done.at) live.current.onPickShell?.(done.at.k, done.at.i);
                    else if (Math.abs(done.dy) > 40 && Math.abs(done.dy) > Math.abs(done.dx) * 1.5) {
                        ring.offset = done.raw;
                        ring.goal = Math.round(done.raw);
                        toward(done.dy > 0 ? -1 : 1);
                    } else ring.goal = Math.round(ring.offset + ring.vel * 0.25);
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
            // browsing: the next row up or down in the middle, where it was left; past the last, the rows only lean that
            // way and back
            const toward = d => {
                const k = stepRow(browseRow, d);
                if (k !== browseRow) browseRow = k;
                else if (motion) rowVel += d * 1.2;
            };
            // browsing, the wheel (or a two-finger swipe) moves the row: a mouse's notch is one console
            const onWheel = e => {
                if (!live.current.browsing) return;
                e.preventDefault();
                const ring = rings[browseRow], d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                if (e.deltaMode === 1 || Math.abs(d) >= 60) {
                    ring.goal = Math.round(ring.goal) + Math.sign(d);
                    lastWheel = -1e9;
                    return;
                }
                ring.offset += d / slotPx();
                ring.vel = 0;
                lastWheel = performance.now();
                ring.goal = Math.round(ring.offset);
            };
            const onClick = e => {
                if (!swallow) return;
                swallow = false;
                e.preventDefault();
                e.stopPropagation();
                photoAct?.();
                photoAct = null;
            };

            // it floats: a knock at a point (world) pushes it back there, and it springs back (`kick`, settled in the tick)
            const kick = { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), w: new THREE.Vector3() };
            const local = new THREE.Vector3();
            const bump = (point, k = 1) => {
                if (!motion) return;
                A.device.worldToLocal(local.copy(point));
                kick.w.x -= local.y * 0.5 * k;
                kick.w.y += local.x * 0.3 * k;
                kick.v.z -= 0.6 * k;
            };
            // a press: the button sinks, the d-pad tips towards the arm, the power switch slides (the DS's springs back). A
            // touch on the screens knocks it where it was touched (`tapped`): the button the page then presses for it only sinks
            let tapped = -Infinity;
            const press = (o, dir, held) => {
                o.userData.press = 1;
                o.userData.at = performance.now();
                o.userData.dir = dir;
                if (o === A.power) o.userData.to = !live.current.open;   // (a Game Boy's switch goes there at once)
                // (a slide doesn't knock the console about, nor a held key's repeats)
                if (o !== A.power && !held && performance.now() - tapped > 400) bump(o.getWorldPosition(local));
            };
            // browsing (the console shut), the d-pad moves the carousel: left and right along the row, up and down to the next
            // row (the page picks the one in the middle on A)
            const onPress = e => {
                const { name, dir, held } = e.detail;
                // a file it won't take: it shakes its head
                if (name === 'shake') { if (motion) kick.w.y += 1.5; return; }
                if (name === 'unplug') return cable.release();   // (B, while the cable has the screen)
                if (live.current.browsing) {
                    if (name !== 'dpad') return;
                    if (dir === 'up' || dir === 'down') toward(dir === 'up' ? -1 : 1);
                    else rings[browseRow].goal = Math.round(rings[browseRow].goal) + (dir === 'left' ? -1 : 1);
                    return;
                }
                const o = name === 'power' ? A.power : A.model.getObjectByName(name);
                if (o) press(o, dir, held);
            };
            window.addEventListener('ds-press', onPress);

            // at rest it draws 30 frames a second: nothing pressed, moved or changed for STILL ms, nothing on its way (the
            // entrance, a card going in, a drag, the head talking, the move to /fireworks). Its float and the room's waves
            // are slow enough; the next move or change brings it back to 60 at once
            const STILL = 3000;
            let born = 0, stirred = 0, props = [];   // (`born`: the first frame)
            const stir = () => { stirred = performance.now(); };
            window.addEventListener('pointermove', onMove);
            for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'ds-press', 'dragover']) window.addEventListener(type, stir, { passive: true });
            window.addEventListener('pointerdown', onDown, true);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            window.addEventListener('click', onClick, true);
            window.addEventListener('wheel', onWheel, { passive: false });
            window.addEventListener('wheel', onTurn, { passive: false, capture: true });
            window.addEventListener('touchmove', noPinch, { passive: false });
            document.documentElement.addEventListener('mouseleave', onLeave);

            const up = new THREE.Vector3(0, 1, 0);
            const slotAt = new THREE.Vector3(), outward = new THREE.Vector3(), entry = new THREE.Vector3(), inside = new THREE.Vector3();
            const front = new THREE.Vector3(), rise = new THREE.Vector3(), aside = new THREE.Vector3();
            const facing = new THREE.Matrix4(), qFace = new THREE.Quaternion(), qSwing = new THREE.Quaternion(), qFlip = new THREE.Quaternion(), euler = new THREE.Euler();
            const box = new THREE.Box3(), corner = new THREE.Vector3(), area = [0, 0, 0, 0];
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
            let spin = motion ? 0 : 1, s = 0, last = performance.now(), shown = false, drop = 3, fall = 0, jaw = -1, cornered = 0, tiltX = 0, tiltY = 0;
            let inked = true;   // the top layer has something on it (a card over a screen); without, it's cleared once and left
            let hidAt = -Infinity;
            const lit = [[0, 0, 0, 0], [0, 0, 0, 0]];
            // browsing: the one reported in the middle; how far in the carousel's crowd has come
            let wasBrowsing = false, reported = '', crowd = 0, crowdVel = 0;
            // the colours either side, outside the carousel: how far in (`peek`), the one pointed at
            let peekVel = 0, peekHover = -1;
            // the pointer near the power switch (the DS's right side, a Game Boy's top edge): how far the console has turned it
            // out (and it's under the pointer, give or take: the slider itself is a small target)
            let reach = 0, reachVel = 0, switchPx = Infinity;
            const switchAt = new THREE.Vector3();
            // the volume, set on the model (`setVol`: told to the page, for the game's sound and the menu's blips, and shown a
            // moment beside it); `vreach`: its side turned out, pointed at; `volDrag`: a drag on it
            let vreach = 0, vreachVel = 0, volPx = Infinity, onVol = false, vol = clamp(live.current.volume ?? 1), volAt = -Infinity, volDrag = null;
            const volPoint = new THREE.Vector3();
            const setVol = v => { vol = clamp(v); volAt = performance.now(); live.current.onVolume?.(vol); };
            // a file dragged over the page (`lure`: the page's ref to where its pointer is) draws a Game Boy: it leans and
            // drifts towards it, and comes forward, the more the nearer its screen (`pull`: x, y towards it, z forward)
            const pull = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, lureAt = new THREE.Vector3();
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
            // makes that level the ceiling. Not in the first GRACE ms: the entrance, the lid, the screens coming on and
            // the page's own first work are no measure of the GPU (and a step is a stall itself: both canvases resized)
            const GRACE = 3000;
            const sharp = sharpest();
            const levels = [sharp, Math.min(sharp, 1.5), Math.min(sharp, 1.25), 1].filter((r, i, all) => i === 0 || r !== all[i - 1]);
            let level = 0, ceiling = 0, floor = levels.length - 1, raised = -Infinity, probe = 0, slow = 0, fast = 0, frames = 0, since = 0;
            const setLevel = (n, now) => {
                if (n < level) raised = now;
                level = n;
                for (const r of [gl, pen]) r.setPixelRatio(levels[n]);
                resize();
            };
            const govern = (now, gap) => {
                if (gap > 250 || now - born < GRACE) { frames = 0; since = now; return; }
                frames++;
                if (now - since < 1500) return;
                const fps = (frames * 1000) / (now - since);
                frames = 0;
                since = now;
                if (probe) {
                    if (fps < probe + 4) { floor = level - 1; setLevel(level - 1, now); }
                    probe = slow = fast = 0;
                } else if (fps < 50) {
                    fast = 0;
                    if (++slow >= 2 && level < floor) {
                        if (now - raised < 5000) ceiling = level + 1;
                        probe = fps;
                        slow = 0;
                        setLevel(level + 1, now);
                    }
                } else if (fps > 57) {
                    slow = 0;
                    if (++fast >= 3 && level > ceiling) { fast = 0; setLevel(level - 1, now); }
                } else slow = fast = 0;
            };

            const tick = now => {
                raf = requestAnimationFrame(tick);
                const L = live.current;
                if (L.paused) return;   // covered by the page (/fireworks): nothing to draw
                const { open, talking, working } = L;
                const targetK = ROWS[L.kind] ? L.kind : dsRow, target = L.picks?.[targetK] ?? 0, browse = L.browsing;
                const watched = [open, working, L.card, L.chatting, browse, targetK, target, L.backdrop, talking];
                if (watched.some((v, i) => v !== props[i])) { props = watched; stirred = now; }
                const fw = glide.at(now);
                const still = now - stirred > STILL && now - born > 6000 && spin === 1 && !phase && !grab && !swipe && !peeling && !cable.moving && !wall.moving && !stickers.some(st => st.state !== 'on' || st.f > 0.001) && !talking && (fw === 0 || fw === 1);
                // about 60 frames a second at most (on a 120 Hz screen every other refresh: twice that would only double
                // the work), 30 at rest
                if (now - last < (still ? 28 : 10)) return;
                const gap = now - last;
                dt = Math.min(0.05, gap / 1000);
                last = now;
                // (the adaptive quality only counts frames when it isn't resting at 30 on purpose)
                if (still) { frames = 0; since = now; } else govern(now, gap);

                // entrance: rises from below spinning one and a half turns, shut, and stops with the lid towards you
                spin = Math.min(1, spin + dt / SPIN);
                if (spin < 1) {
                    rings[targetK].offset = rings[targetK].goal = target;
                    rings[targetK].vel = 0;
                    row = browseRow = targetK;
                    if (activeK !== targetK || current !== target) wear(targetK, target);
                }
                // browsing starts at the console in front (or, once it's shut, the one tapped beside it); the row follows the
                // hand, then settles on one
                if (browse && !wasBrowsing) {
                    rings.forEach((ring, k) => { if (ring) ring.goal = nearest(k, L.picks?.[k] ?? 0, ring.offset); });
                    browseRow = activeK;
                }
                if (browse && startAt !== null && s === 0) { rings[activeK].goal = startAt; startAt = null; }
                if (!browse && wasBrowsing) startAt = null;
                wasBrowsing = browse;
                let home = 0;
                ROWS.forEach((R, k) => {
                    if (!R) return;
                    const ring = rings[k], mine = nearest(k, k === targetK ? target : L.picks?.[k] ?? 0, ring.offset);
                    if (k === targetK) home = mine;
                    if (browse) {
                        if (k !== browseRow || (!swipe && now - lastWheel > 160)) [ring.offset, ring.vel] = motion ? spring(ring.offset, ring.vel, ring.goal, 60, 11) : [ring.goal, 0];
                    } else [ring.offset, ring.vel] = motion ? spring(ring.offset, ring.vel, mine, 70, 11) : [mine, 0];
                });
                if (browse) {
                    // where it's going, not where it is on its way (Enter right after an arrow picks the one the arrow
                    // went to); under a finger, where it is
                    const headed = colourAt(browseRow, swipe ? rings[browseRow].offset : rings[browseRow].goal), centred = `${browseRow}:${headed}`;
                    if (centred !== reported) { reported = centred; L.onCentre?.(browseRow, headed); }
                } else reported = '';
                [row, rowVel] = motion ? spring(row, rowVel, browse ? browseRow : targetK, 60, 12) : [browse ? browseRow : targetK, 0];
                // the camera's scale, springing to the browsed console's (or the front one's)
                const withCamera = !browse && (!working || !!L.shooting) && !!deck.cards[wanted]?.camera && targetK === activeK && target === current;
                if (withCamera !== tall) { tall = withCamera; sizeScreens(); }
                const frameGoal = browse ? rowFits[browseRow] : fitOf(ROWS[targetK].twins[target].P.name);
                const raiseGoal = tall ? clamp(A.openHeight / 2 + TALL - (viewSeen * 0.48) / frameGoal, TALL / 2) : 0, raised = raise;
                [raise, raiseVel] = motion ? spring(raise, raiseVel, raiseGoal, 50, 14) : [raiseGoal, 0];
                [frameK, frameVel] = motion ? spring(frameK, frameVel, frameGoal, 50, 14) : [frameGoal, 0];
                if (Math.abs(frameK - framed) > framed * 1e-4 || Math.abs(raise - raised) > 1e-4) frameAt(frameK);
                // the row shrinks once it's shut, and grows back (the picked one in front) before it opens
                const zoomGoal = browse && s === 0 ? SMALL : 1;
                [zoom, zoomVel] = motion ? spring(zoom, zoomVel, zoomGoal, 70, 10) : [zoomGoal, 0];
                const switching = current !== target || activeK !== targetK || browse || zoom < 0.97 || Math.abs(rings[targetK].offset - home) > 0.02 || Math.abs(row - targetK) > 0.02;

                // another card: the page's `card` changed (a drop here, or a tap on the list). Not when it's another colour's
                // own (a colour being picked): that one comes with the colour (`wear`)
                // a game dropped on the screen (the page's `game`): its cartridge, labelled from the ROM (in the Color's black for
                // a Color game, else grey), pops up where it was let go; the page puts it in (its `card`) as it does a card
                if (L.game !== lastGame) {
                    lastGame = L.game;
                    const c = L.game && decks.cart.cards[L.game.i];
                    if (c?.game) {
                        const { material } = c.label, old = material.map;
                        material.map = gameFace(THREE, L.game, fonts, { brand: MODELS[A.name]?.brand ?? MODELS.dmg.brand, aspect: cartAspect });
                        material.map.anisotropy = old.anisotropy;
                        material.map.flipY = false;
                        old.dispose();
                        for (const r of [gl, pen]) r.initTexture(material.map);   // (now, not in the frame it comes up in)
                        c.plastic.color.set(L.game.cgb ? '#2a2a2e' : MODELS.dmg.cart);
                        // (one already in (the scene built again round it: Vite's hot reload) only gets its label)
                        if (c.state !== 'in') {
                            raycaster.setFromCamera(dropAt.set((L.game.at.x / viewW) * 2 - 1, -((L.game.at.y + (edge ? scrollY : 0)) / viewH) * 2 + 1), camera);
                            if (!raycaster.ray.intersectPlane(dragPlane, c.home)) c.home.set(0, 0, DRAG_Z);
                            c.pos.copy(c.home);
                            c.vel.set(0, 0, 0);
                            Object.assign(c, { state: 'home', face: 1, u: 0, grow: motion ? 0 : 1 });
                        }
                    }
                }
                if (L.shooting && !cameraAsked && decks.cart.cards.at(-1).camera) fetchCamera(decks.cart.cards.at(-1));
                if (L.card !== lastCard && targetK === activeK && target === current && deck.cards[L.card]?.ready !== false) wanted = lastCard = L.card;
                if (!phase && wanted !== slotted && spin === 1) {
                    if (motion) {
                        phase = 'close';
                        swapSide = deck.cards[wanted >= 0 ? wanted : slotted].pos.x < 0 ? -1 : 1;
                    } else {
                        if (slotted >= 0) deck.cards[slotted].state = 'home';
                        if (wanted >= 0) deck.cards[wanted].state = 'in';
                        slotted = wanted;
                        L.onSeated?.(slotted);
                    }
                }
                const lidOpen = open && !switching && !phase;
                const was = s;
                // (a Game Boy has no lid to swing shut: off is its switch, so its clock runs down at once, in about 0.2 s)
                if (spin === 1) s = motion ? clamp(s + (lidOpen ? dt : -(A.lid ? (phase ? 2.4 : 1.3) : 6) * dt), END) : lidOpen ? END : 0;
                // the lid lands with a clack (a Game Boy's switch clicks as it gets there, below)
                if (A.lid && was > 0 && s === 0) bump(A.hinge.getWorldPosition(local), 0.8);
                if (A.lid && was < END && s === END) bump(A.hinge.getWorldPosition(local), 0.3);
                if (phase === 'close' && s === 0) phase = 'tilt';
                const tipped = phase === 'tilt' || phase === 'out' || phase === 'fly';
                if (motion) [bow, bowVel] = spring(bow, bowVel, tipped ? 1 : 0, 80, 9);
                if (phase === 'tilt' && bow > 0.8) {
                    if (slotted >= 0) { phase = 'out'; deck.cards[slotted].state = 'out'; deck.cards[slotted].u = 1; }
                    else phase = 'fly';
                }
                if (phase === 'fly' && wanted < 0) phase = 'back';
                if (phase === 'fly' && !['fly', 'into'].includes(deck.cards[wanted].state)) {
                    if (grab === deck.cards[wanted]) grab = null;
                    deck.cards[wanted].state = 'fly';
                    deck.cards[wanted].high = true;
                }
                if (phase === 'back' && bow < 0.03 && Math.abs(bowVel) < 0.15) phase = null;

                // another console picked: shut, they all look alike, so the front one simply takes its place (and the screens)
                if ((current !== target || activeK !== targetK) && s === 0) wear(targetK, target);
                const arrive = easeOut(spin);
                // then the lid swings open on the hinge with a small overshoot, and the screens power on
                const unfold = A.lid ? easeOut(s / 0.9) : 0, boot = clamp((s - 0.7) / 0.35);
                if (A.lid) A.lid.rotation.x = lerp(0, OPEN, easeBack(s / 0.9));
                A.model.position.lerpVectors(A.shutCentre, A.openCentre, unfold).negate();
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
                // each console at its place in its row: further ones set back and turned towards the middle, all leaning into
                // the slide; the rows above and below further back; all floating, each in its own time (the open one less,
                // so its screens stay readable)
                const place = (k, P, group, halo, slot, u, pose) => {
                    const ring = rings[k], rel = around(k, slot - ring.offset), r = clamp(Math.abs(rel)) * Math.sign(rel), focus = 1 - clamp(Math.abs(rel));
                    const beside = k === activeK ? peek : 0, away = clamp(Math.abs(k - row));
                    const side = clamp(Math.abs(rel)) * beside;   // beside the open one: smaller, set back and turned less
                    // in the carousel, the middle one a little bigger
                    const size = scale * zoom * (1 + 0.2 * focus * small * (1 - away)) * lerp(1, PEEK, side);
                    const float = motion ? arrive : 0, calm = 1 - 0.6 * u, seed = slot + k * 3.1;
                    const bob = Math.sin(now / 1300 + seed * 1.7) * 0.05 * float;
                    const sway = Math.sin(now / 2100 + seed) * 0.02 * float * calm, nod = Math.sin(now / 1700 + seed * 0.7) * 0.015 * float * calm;
                    group.rotation.set(pitch0 - 0.1 * u + nod + (pose?.rx ?? 0), yaw0 - r * lerp(lerp(0.55, 0.4, small), 0.3, beside) + (pose?.ry ?? 0),
                        roll0 - within(ring.vel * 0.025, 0.2) + sway + (pose?.rz ?? 0));
                    group.position.set(rel * spacing * ROWS[k].pitch * zoom + (pose?.x ?? 0), bob * zoom - (1 - arrive) * 3 + (rowY[k] - rowYAt(row)) * zoom + (pose?.y ?? 0),
                        -Math.abs(r) * lerp(lerp(1.6, 0.9, small), 0.2, beside) + focus * small * 0.5 * (1 - away) - away * 0.8 + (pose?.z ?? 0));
                    group.scale.setScalar(size);
                    // the shadow halo follows it and its height (shut or open), a little below it; and further back as it turns,
                    // past the side that turns away (or that side goes through it, the shadow drawn over it)
                    halo.position.set(group.position.x + 0.04, group.position.y - 0.12,
                        group.position.z - 0.7 - Math.abs(Math.sin(group.rotation.y)) * (P.width / 2) * size);
                    halo.scale.set(P.width / 0.6 * 1.02, lerp(P.shutHeight, P.openHeight, u) / 0.6 * 1.02, 1).multiplyScalar(size);
                    halo.material.opacity = arrive * 0.32;
                };
                // the link cable's guest: beside the console in front, its port's side turned out; with no room there (phones),
                // over the console's bottom corner, in front of it
                const welcome = (t, side) => {
                    const { P, group, shadow } = t, half = (camera.position.z * Math.tan((camera.fov * Math.PI) / 360)) * camera.aspect;
                    const size = PEEK * 1.25, w = (P.width * size) / 2, tight = half - A.width / 2 < 2 * w + 0.3, was = group.scale.x;
                    tmp.set(side * (tight ? half * 0.78 - w : Math.min(A.width / 2 + w + 1.6, half - w - 0.15)), tight ? -0.62 * edgeH : 0.1, tight ? 1.1 : 0.1).sub(group.position).multiplyScalar(t.come);
                    group.position.add(tmp);
                    shadow.position.add(tmp);
                    group.rotation.y = lerp(group.rotation.y, -PORTS[P.name].side * 0.6, t.come);
                    group.scale.setScalar(lerp(was, size, clamp(t.come)));
                    shadow.scale.multiplyScalar(group.scale.x / was);
                };
                [linkTurn, linkTurnVel] = motion ? spring(linkTurn, linkTurnVel, cable.turn, 45, 13) : [cable.turn, 0];
                // the pointer coming near the power switch turns its side out (the DS's right side, a Game Boy's top edge
                // tips towards you), so the switch can be slid (further away before it turns back)
                switchPx = Infinity;
                if (fine && pointer.inside && !grab && !hovered && !peeling && !stickerHover && !cable.held && !browse && !phase && spin === 1) {
                    A.power.getWorldPosition(switchAt).project(camera);
                    switchPx = Math.hypot(((switchAt.x - ndc.x) * viewW) / 2, ((switchAt.y - ndc.y) * viewH) / 2);
                }
                const nearSwitch = switchPx < (reach > 0.5 ? 200 : 120);
                if (motion) [reach, reachVel] = spring(reach, reachVel, nearSwitch ? 1 : 0, 45, 13);
                // and near the volume, its side (it's set with the wheel, or a drag up and down, there)
                volPx = Infinity;
                if (A.volume && fine && pointer.inside && !grab && !hovered && !peeling && !stickerHover && !cable.held && !plugHover && !browse && !phase && spin === 1) {
                    A.volume.getWorldPosition(volPoint).project(camera);
                    volPx = Math.hypot(((volPoint.x - ndc.x) * viewW) / 2, ((volPoint.y - ndc.y) * viewH) / 2);
                }
                const nearVol = !!volDrag || volPx < (vreach > 0.5 ? 160 : 90);
                if (motion) [vreach, vreachVel] = spring(vreach, vreachVel, nearVol ? 1 : 0, 45, 13);
                else vreach = nearVol ? 1 : 0;
                onVol = !!volDrag || (vreach > 0.5 && volPx < 55);
                // (quieter, its edge rolls down; as exported half way)
                if (A.volume) A.volume.rotation.y = -A.volSide * (0.5 - vol) * A.volTurn;
                const ds = A.name === 'ds';
                // a file over the page: from the screen to the pointer (canvas pixels, y up), a pull that way, easing off as
                // the pointer nears the screen, where it comes forward instead
                let gx = 0, gy = 0, gz = 0;
                const lured = !ds && spin === 1 && !browse && !phase && L.lure?.current;
                if (lured) {
                    A.marks.bottom.anchor.getWorldPosition(lureAt).project(camera);
                    const dx = lured.x - ((lureAt.x + 1) / 2) * viewW, dy = ((1 - lureAt.y) / 2) * viewH - lured.y - (edge ? scrollY : 0);
                    const d = Math.max(1, Math.hypot(dx, dy)), close = clamp(1 - d / Math.max(viewW, viewH));
                    const lean = (Math.min(1, d / 150) * (0.4 + 0.6 * close)) / d;
                    [gx, gy, gz] = [dx * lean, dy * lean, close];
                }
                if (motion) for (const [a, g] of [['x', gx], ['y', gy], ['z', gz]]) [pull[a], pull[`v${a}`]] = spring(pull[a], pull[`v${a}`], g, 40, 10);
                // the front one: knocked about, leaning towards a card held near (or a file), tipping its back edge to the card on a swap
                place(activeK, A, A.device, A.shadow, current, unfold, {
                    x: kick.p.x + pull.x * A.width * 0.12, y: kick.p.y - bow * 0.35 + pull.y * A.width * 0.08, z: kick.p.z + attend * 0.12 + pull.z * 0.2,
                    rx: kick.r.x + bow * 0.42 + attend * 0.05 + (A.switch?.top ? reach * 0.55 : 0) - pull.y * 0.3,
                    ry: kick.r.y + bow * swapSide * 0.32 + attend * attendSide * 0.2 - (A.switch?.top ? 0 : reach * 0.75) - (A.volSide ?? 0) * Math.max(vreach * 0.6, linkTurn) + pull.x * 0.4,
                    rz: kick.r.z - bow * swapSide * 0.18 - attend * attendSide * 0.1,
                });
                // the beam: up while a file's drawing it (its far end staying where the pointer last was as it goes)
                beamOn = motion ? clamp(beamOn + (lured ? dt * 4 : -dt * 3)) : lured ? 1 : 0;
                if (lured) { beamTo.x = lured.x; beamTo.y = lured.y + (edge ? scrollY : 0); }
                if (beamOn > 0) {
                    A.marks.bottom.anchor.getWorldPosition(lureAt).project(camera);
                    drawBeam(now, ((lureAt.x + 1) / 2) * viewW, ((1 - lureAt.y) / 2) * viewH, fitOf(A.name) * A.sw * 0.42);
                } else if (tint) {
                    beam.style.visibility = 'hidden';
                    tint = null;
                }
                const tags = labels.current?.children ?? [];
                let tag = 0;
                ROWS.forEach((R, k) => {
                    if (!R) { tag += L.kinds[k].shells.length; return; }
                    const nearRow = clamp(1.6 - Math.abs(k - row));
                    R.twins.forEach((t, i) => {
                        const P = t.P;
                        // in the carousel, its row and the ones next to it; otherwise the next ones either side, pointed at a
                        // little bigger and further in
                        const rel = around(k, i - rings[k].offset), mine = k === activeK;
                        t.lift += ((mine && i === peekHover ? 1 : 0) - t.lift) * (motion ? Math.min(1, dt * 12) : 1);
                        // (or it's the link cable's guest, on its way in: `come`)
                        const comes = mine && i === guestOf(guestSide) ? cable.come : 0;
                        if (comes || t.come) {
                            if (comes && guestKick) { t.comeVel += guestKick; guestKick = 0; }
                            [t.come, t.comeVel] = motion ? spring(t.come, t.comeVel, comes, 60, 12) : [comes, 0];
                            if (!comes && t.come < 0.001) t.come = t.comeVel = 0;
                        }
                        const shown = Math.max(clamp(crowd, 1.2) * nearRow, mine ? peek * clamp(2 - Math.abs(rel)) : 0, clamp(t.come)) * (1 + 0.12 * t.lift);
                        t.group.visible = t.shadow.visible = !(mine && i === current) && shown > 0.01;
                        t.twin.position.copy(P.shutCentre).negate();
                        // its own card in its slot, as far out as one in the front console: a copy (the same meshes, the same
                        // label) of the job's card or cartridge
                        const own = mine && i === current ? -1 : L.slots?.[k]?.[i] ?? -1, ownDeck = decks[P.style];
                        if (own !== t.card || t.deck !== ownDeck) {
                            if (t.copy) t.group.remove(t.copy);
                            t.card = own;
                            t.deck = ownDeck;
                            t.copy = own >= 0 ? ownDeck.cards[own].group.clone() : null;
                            if (t.copy) {
                                t.twin.updateMatrix();
                                t.copy.position.set(P.slot.x, P.slot.y, P.slot.z + ownDeck.h / 2 - P.seated).applyMatrix4(t.twin.matrix);
                                t.copy.quaternion.setFromAxisAngle(up, Math.PI);   // label down, contacts in, as it went in
                                t.copy.scale.setScalar(1);
                                t.copy.visible = true;
                                if (ownDeck.cards[own].camera) t.copy.quaternion.identity();   // (its front is where its lens is)
                                t.group.add(t.copy);
                            }
                        }
                        if (t.group.visible) {
                            place(k, P, t.group, t.shadow, i, 0, { x: -Math.sign(rel) * t.lift * peek * 0.06 * P.width });
                            t.group.scale.multiplyScalar(shown);
                            t.shadow.scale.multiplyScalar(shown);
                            if (t.come > 0.001) welcome(t, Math.sign(around(k, i - current)));
                        }
                        // its name under it, while browsing its row
                        const label = tags[tag++];
                        if (!label) return;
                        const g = mine && i === current ? A.device : t.group;
                        const show = browse && small > 0.5 && k === browseRow && g.visible ? clamp((small - 0.5) * 2) * clamp(crowd) : 0;
                        // eased (about a quarter of a second), so a row's names fade as the rows change
                        const before = fades.get(label) ?? 0, eased = motion ? before + (show - before) * Math.min(1, dt * 12) : show;
                        const seen = Math.abs(show - eased) < 0.002 ? show : eased;
                        if (seen !== before) { fades.set(label, seen); label.style.opacity = seen.toFixed(3); }   // (31 of them, every frame, otherwise)
                        if (seen < 0.002) return;
                        tmp.copy(g.position).setY(g.position.y - (P.shutHeight / 2) * g.scale.x - 0.12).project(camera);
                        const focus = 1 - clamp(Math.abs(rel));
                        label.style.transform = `translate(${((tmp.x + 1) / 2) * viewW}px, ${((1 - tmp.y) / 2) * viewH}px) translate(-50%, 0) scale(${1 + 0.15 * focus})`;
                        label.classList.toggle('is-centred', focus > 0.5);
                    });
                });
                if (ds) topGlass.material.color.setScalar(boot);
                const on = lidOpen && s > A.on;
                const screenEls = A.marks.top ? [topEl, bottomEl] : [bottomEl];
                if (on !== shown) {
                    shown = on;
                    if (!on) hidAt = now;
                    live.current.onLit?.(on);   // (a Game Boy's boot waits for it)
                    // off at once, on more slowly: WebGL can't hide the DOM, so it must be gone before the lid swings
                    for (const element of screenEls) {
                        element.style.transition = `opacity ${on ? 300 : 100}ms var(--ease)`;
                        element.style.opacity = on ? '1' : '0';
                        element.inert = !on;
                    }
                }
                for (const o of A.pressable) {
                    const p = (o.userData.press *= 0.8), { rest, dir } = o.userData;
                    if (o === A.dpad) {
                        o.position.y = rest.y - p * 0.01;
                        o.rotation.set(dir === 'up' ? -0.16 * p : dir === 'down' ? 0.16 * p : 0, 0, dir === 'left' ? 0.16 * p : dir === 'right' ? -0.16 * p : 0);
                    } else o.position.y = rest.y - p * 0.025;
                }
                const slid = (now - A.power.userData.at) / 1000, ease = x => x * x * (3 - 2 * x);
                if (ds) {
                    // the DS's switch slides to the end of its slot (towards the hinge), is held there a moment and goes back,
                    // easing in and out both ways
                    A.power.position.z = A.power.userData.rest.z - 0.1 * (slid < 0.16 ? ease(slid / 0.16) : 1 - ease(clamp((slid - 0.3) / 0.24)));
                } else {
                    // a Game Boy's stays where it's slid: on while the console is (off for a cartridge to go in), and the way it
                    // was pushed as soon as it's pushed (the page switches the console a moment later)
                    const { axis, travel } = A.switch, power = A.power.userData;   // (exported ON)
                    const want = slid < 0.3 ? power.to : lidOpen || (open && s > 0 && !phase && !browse);
                    const before = power.on;
                    power.on = motion ? clamp(power.on + (want ? 1 : -1) * dt / 0.16) : +want;
                    // it clicks as it gets to either end
                    if (power.on !== before && (power.on === 0 || power.on === 1)) bump(A.power.getWorldPosition(local), 0.3);
                    A.power.position[axis] = power.rest[axis] + travel * (ease(power.on) - 1);
                }

                // the depth-only copy follows the device; the slot as it is this frame
                A.device.updateMatrixWorld(true);
                A.ghostDevice.position.copy(A.device.position);
                A.ghostDevice.quaternion.copy(A.device.quaternion);
                A.ghostDevice.scale.copy(A.device.scale);
                A.ghost.position.copy(A.model.position);
                if (A.ghostLid) A.ghostLid.rotation.x = A.lid.rotation.x;
                A.ghostDevice.updateMatrixWorld(true);
                slotAt.copy(A.slot).applyMatrix4(A.model.matrixWorld);
                outward.set(0, 0, -1).transformDirection(A.model.matrixWorld);
                front.set(0, 1, 0).transformDirection(A.model.matrixWorld);   // the way its front (the DS's shut lid) faces
                // (offsets at the device's size: it shrinks in the carousel, a card in it with it)
                const cards = deck.cards, cw = deck.w, ch = deck.h;
                entry.copy(slotAt).addScaledVector(outward, (ch / 2 + 0.13) * A.device.scale.x);
                inside.copy(slotAt).addScaledVector(outward, -(ch / 2 - A.seated) * A.device.scale.x);
                // a card on its way in first stops here: over the slot and in front of the console, clear of it
                rise.copy(entry).addScaledVector(outward, 0.5).addScaledVector(front, 0.9);

                // the cards; `dealt`: how long the work view has been calling them in
                relabel(false);
                dealt = working && spin === 1 ? dealt + dt : 0;
                raycaster.setFromCamera(ndc, camera);
                hovered = !grab && pointer.inside ? cardUnder()?.card ?? null : null;
                peekHover = fine && !grab && !hovered && !cable.held && !plugHover && pointer.inside && peek > 0.5 ? twinUnder() : -1;
                onSwitch = reach > 0.5 && switchPx < 45;
                const aimed = grab && raycaster.ray.intersectPlane(dragPlane, at);
                const deviceHalf = (lerp(A.shutHeight, A.openHeight, unfold) / 2) * zoom;
                near = 0;
                if (grab) {
                    const dx = Math.max(0, Math.abs(grab.pos.x - A.device.position.x) - A.width / 2);
                    const dy = Math.max(0, Math.abs(grab.pos.y - A.device.position.y) - deviceHalf);
                    near = clamp(1 - Math.hypot(dx, dy) / 1.2);
                    attendSide = grab.pos.x < A.device.position.x ? -1 : 1;
                }
                for (const c of cards) {
                    if (c.state === 'held' && c.i !== wanted) c.state = 'home';
                    // a game's, once it's left where it was dropped: off the top of the view when it comes out
                    if (c.game && c.state !== 'home') c.home.set(0, edgeH * 2.5, CARD_Z);
                    if (c.grow < 1) c.grow = Math.min(1, c.grow + dt * 4);
                    c.lift += ((c === grab || c === hovered ? 1 : 0) - c.lift) * Math.min(1, dt * 12);
                    if (c.state === 'drag') {
                        if (aimed) goal.copy(at).sub(c.offset);
                        if (motion) springTo(c.pos, c.vel, goal, 260, 24);
                        else c.pos.copy(goal);
                    } else if (c.state === 'home') {
                        // floating at its place in the work view, dealt one after another (90 ms apart); anywhere else, away
                        goal.copy(c.game || (c.camera ? L.shooting && c.ready : working && !L.shooting && (!motion || dealt > 0.05 + c.i * 0.09)) ? c.home : c.away);
                        // a game's, dropped, sets off at once: over the slot if it's empty, else beside the console (out of the
                        // way of the one coming out) until its turn
                        if (c.game && c.i === wanted && phase && phase !== 'back') {
                            if (slotted >= 0) goal.set(A.device.position.x + swapSide * ((A.width / 2) * A.device.scale.x + cw * 0.7), rise.y - 0.4, CARD_Z + 0.3);
                            else goal.copy(rise);
                        }
                        // (on its way from the slot, the next card sets off once this one is nearly there, or they'd cross)
                        if (c.leaving !== undefined && ((c.leaving += dt) > 0.9 || c.pos.distanceTo(goal) < 0.7)) {
                            c.leaving = undefined;
                            if (phase === 'out') phase = wanted >= 0 ? 'fly' : 'back';
                        }
                        // pointed at, it comes forward; in a hand it rises out of it instead (forward, it'd go into the next)
                        if (hand) goal.y += c.lift * 0.3;
                        else goal.z += c.lift * 0.15;
                        if (motion) {
                            goal.y += Math.sin(now / 1000 + c.i * 2.1) * 0.06;
                            if (c.game && c.i === wanted) springTo(c.pos, c.vel, goal, 90, 19);
                            else springTo(c.pos, c.vel, goal, working ? 28 : 40, 7);
                        } else c.pos.copy(goal);
                    } else if (c.state === 'held') {
                        // dropped on the console: it steps aside, or the lid would swing through it as it shuts
                        aside.set(A.device.position.x + swapSide * ((A.width / 2) * A.device.scale.x + cw * 0.8), c.pos.y, CARD_Z);
                        if (motion) springTo(c.pos, c.vel, aside, 60, 12);
                        else c.pos.copy(aside);
                    } else if (c.state === 'fly') {
                        // up over the slot in front of the console, still facing you; there it turns over and goes down into it
                        if (c.high && c.pos.distanceTo(rise) < 0.15) c.high = false;
                        springTo(c.pos, c.vel, c.high ? rise : entry, 120, 22);
                        if (!c.high && c.pos.distanceTo(entry) < 0.06 && c.face < 0.05) { c.state = 'into'; c.u = 0; }
                    } else if (c.state === 'into' || c.state === 'out') {
                        // contacts first into the slot, faster and faster, and click; out, it springs up and floats home
                        c.u = clamp(c.u + (c.state === 'into' ? dt / 0.22 : -dt / 0.3));
                        c.pos.lerpVectors(entry, inside, c.u * c.u);
                        if (c.state === 'into' && c.u === 1) {
                            c.state = 'in';
                            slotted = c.i;
                            L.onSeated?.(c.i);
                            bump(slotAt, 1.5);
                            phase = 'back';
                        } else if (c.state === 'out' && c.u === 0) {
                            c.state = 'up';
                            c.vel.copy(outward).multiplyScalar(3);
                            slotted = -1;
                        }
                    } else if (c.state === 'up') {
                        // out of the slot (at the back of a Game Boy), it first rises over it and comes in front of the console,
                        // the way a card comes in, then floats home (straight there, it would go down through the console's side)
                        springTo(c.pos, c.vel, rise, 120, 17);
                        if (c.pos.distanceTo(rise) < 0.25) {
                            c.state = 'home';
                            c.leaving = 0;
                        }
                    } else c.pos.copy(inside);
                    // turned to the camera, swinging a little with its motion; at the slot, square with it and turned over on its
                    // long side, label down (out the back) and contacts first, the way a card goes into a real one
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
                    c.group.quaternion.slerpQuaternions(A.device.quaternion, qFace, turn).multiply(qFlip.setFromAxisAngle(up, c.camera ? 0 : Math.PI * (1 - turn)));   // (the camera goes in facing you: its lens, and the sticker over the slot)
                    c.group.position.copy(c.pos);
                    // the camera's ball turns in its dish, after the pointer
                    if (c.eye) c.eye.rotation.y = tiltY * 5;
                    const size = lerp(A.device.scale.x, c.size ?? cardScale, turn);
                    // (a dropped game's cart comes up from 30% of its size, its shadow with it, darkening as it comes)
                    const pop = 0.3 + 0.7 * easeOut(c.grow ?? 1);
                    c.group.scale.setScalar(size * (1 + 0.05 * c.lift) * pop);
                    c.group.visible = Math.abs(c.pos.x) < edgeW + cw && Math.abs(c.pos.y) < edgeH + cw;
                    // its shadow, on what's behind it: the console (roughly its front), or the room
                    const overDevice = Math.abs(c.pos.x - A.device.position.x) < (A.width / 2) * zoom && Math.abs(c.pos.y - A.device.position.y) < deviceHalf;
                    const back = overDevice ? A.device.position.z + 0.45 : ROOM_Z;
                    const height = Math.max(0, c.pos.z - back);
                    c.shadow.position.set(c.pos.x + 0.05 * height, c.pos.y - 0.12 * height, back + 0.02);
                    c.shadow.scale.set(cw / 0.6, ch / 0.6, 1).multiplyScalar(size * (1 + 0.12 * height) * pop);
                    c.shadow.rotation.z = resting ? c.roll : 0;
                    // (on the console, a flat shadow would cut through it as it tips: it goes)
                    c.shadow.material.opacity = c.group.visible ? ((0.34 * c.face) / (1 + 0.35 * height)) * (c.grow ?? 1) * (overDevice ? 1 - clamp(bow) : 1) : 0;
                }
                // each card on the room's canvas, or on the top one while it (or its shadow) is over a screen that shows,
                // fading out included, with a margin
                const lighted = shown || now - hidAt < 150;
                if (lighted) A.panes.forEach((g, i) => onView(box.copy(g.geometry.boundingBox).applyMatrix4(g.matrixWorld), lit[i], viewW, viewH));
                const panes = lit.slice(0, A.panes.length);
                let ink = false;
                for (const c of cards) {
                    box.makeEmpty();
                    if (lighted && c.group.visible) box.expandByObject(c.group);
                    if (lighted && c.shadow.material.opacity > 0) box.expandByObject(c.shadow);
                    const r = onView(box, area, viewW, viewH);
                    const over = c.state !== 'in' && panes.some(q => r[0] < q[2] + 24 && r[2] > q[0] - 24 && r[1] < q[3] + 24 && r[3] > q[1] - 24);
                    const layer = over ? penScene : cardScene;
                    if (c.group.parent !== layer) layer.add(c.group, c.shadow);
                    ink ||= over;
                }
                // the stickers: the edge nearest the pointer lifts a little; pulled, it peels along a fold that follows the pull,
                // all of it off it's in hand; let go, it lays down (or goes back)
                stickerHover = fine && !grab && !peeling && !swipe && !cable.held && !plugHover && pointer.inside ? stickerUnder() : null;
                for (const s of stickers) {
                    if ((s.state === 'on' || s.state === 'back') && s.turning) {
                        s.turning = false;
                        const up0 = upright(s.n, holder(s).getWorldQuaternion(new THREE.Quaternion()));
                        raycaster.set(camera.position, s.group.getWorldPosition(holdAt).sub(camera.position).normalize());
                        const to = landing(s, up0 + detent(wrap(s.aim - up0)));
                        raycaster.setFromCamera(ndc, camera);
                        // (turned so, it would hang off the edge: it stays as it was)
                        if (to && to.k === s.k && to.i === s.i) { Object.assign(s, to); attach(s); stand(s); s.dirty = true; } else s.aim = s.spin;
                    }
                    if (s.state === 'on' || s.state === 'back') {
                        const pointed = stickerHover?.s === s;
                        if (pointed && s.f < 0.01) s.theta = Math.atan2(-stickerHover.c, -stickerHover.a);
                        s.hover += ((pointed ? 1 : 0) - s.hover) * (motion ? Math.min(1, dt * 10) : 1);
                        s.f += (0.1 * s.hover - s.f) * (motion ? Math.min(1, dt * (s.state === 'back' ? 16 : 10)) : 1);
                        if (s.state === 'back' && s.f < 0.003) s.state = 'on';
                    } else if (s.state === 'peel') {
                        // how far it's pulled, across its face
                        s.group.updateWorldMatrix(true, false);
                        facePlane.setFromNormalAndCoplanarPoint(holdAt.copy(UP).transformDirection(s.group.matrixWorld), s.group.getWorldPosition(tmp));
                        if (raycaster.ray.intersectPlane(facePlane, holdAt)) {
                            s.group.worldToLocal(holdAt);
                            const da = holdAt.x / s.w - peeling.a, dc = holdAt.z / s.w - peeling.c, pull = Math.hypot(da, dc);
                            if (pull > 0.03) s.theta = Math.atan2(dc, da);
                            s.f += (Math.max(s.f * 0.5, pull * 0.55) - s.f) * Math.min(1, dt * 20);
                        }
                        if (s.f > span(s, s.theta) + 0.05) toHand(s);
                    }
                    if (s.state === 'held') {
                        // under the pointer, in front of the consoles, facing you, swinging with its motion
                        if (raycaster.ray.intersectPlane(dragPlane, holdAt)) holdAt.z = DRAG_Z;
                        if (motion) springTo(s.pos, s.vel, holdAt, 220, 22);
                        else s.pos.copy(holdAt);
                        s.roll += (within(-s.vel.x * 0.08, 0.6) - s.roll) * Math.min(1, dt * 8);
                        s.tilt += (detent(s.twist) - s.tilt) * (motion ? Math.min(1, dt * 14) : 1);
                        facing.lookAt(camera.position, s.pos, up);
                        s.group.quaternion.setFromRotationMatrix(facing).multiply(qSwing.setFromAxisAngle(tmp.set(1, 0, 0), Math.PI / 2)).multiply(qSpin.setFromAxisAngle(UP, s.roll + s.tilt));
                        s.group.position.copy(s.pos);
                        s.group.scale.setScalar(s.size);
                    } else if (s.state === 'edit') {
                        // its words: in the middle, big, facing you, swaying a little; what's typed drawn on it (the caret blinks)
                        if (motion) springTo(s.pos, s.vel, s.goal, 150, 20);
                        else s.pos.copy(s.goal);
                        s.size += (s.goalSize - s.size) * (motion ? Math.min(1, dt * 8) : 1);
                        s.roll += ((motion ? Math.sin(now / 1100) * 0.035 : 0) - s.roll) * Math.min(1, dt * 4);
                        facing.lookAt(camera.position, s.pos, up);
                        s.group.quaternion.setFromRotationMatrix(facing).multiply(qSwing.setFromAxisAngle(tmp.set(1, 0, 0), Math.PI / 2)).multiply(qSpin.setFromAxisAngle(UP, s.roll));
                        s.group.position.copy(s.pos);
                        s.group.scale.setScalar(s.size);
                        const f = editing?.field;
                        if (f) {
                            // the caret stays lit (blinking it repainted the big faces twice a second)
                            const key = `${f.value}\n${f.selectionStart}\n${f.selectionEnd}`;
                            if (key !== editing.key) { editing.key = key; paintWords(s, f.value, { start: f.selectionStart, end: f.selectionEnd, blink: true }); }
                        }
                    } else if (s.state === 'land') {
                        s.u = Math.min(1, s.u + dt / 0.55);
                        s.f = s.span * (1 - s.u * s.u * (3 - 2 * s.u));
                        if (s.u === 1) {
                            s.state = 'on';
                            s.f = 0;
                            if (s.k === activeK && s.i === current) bump(s.group.getWorldPosition(tmp), 0.35);
                        }
                    }
                    if (s.mix < 1) s.mix = motion ? Math.min(1, s.mix + dt / (s.state === 'held' ? 0.16 : 0.3)) : 1;
                    // its points, while it moves (and once more as it settles)
                    const moving = s.state !== 'on' || s.f > 0.0005 || s.mix < 1;
                    if (moving || s.dirty) {
                        const at = s.geometry.getAttribute('position');
                        if (s.state === 'held') droop(s, at.array);
                        else bend(s, at.array, s.f, s.theta, s.state === 'land' ? LAY : PEEL);
                        if (s.mix < 1) blend(s, at.array);
                        at.needsUpdate = true;
                        s.geometry.computeVertexNormals();
                        s.geometry.computeBoundingSphere();
                        s.geometry.computeBoundingBox();
                        s.dirty = moving;
                    }
                    // in hand, on the top canvas; on the front console, there too while it's off its face or over a screen
                    if (s.state === 'held' || s.state === 'edit') { ink = true; continue; }
                    let high = false;
                    if (s.k === activeK && s.i === current && lighted) {
                        high = moving;
                        if (!high) {
                            s.group.updateWorldMatrix(true, false);
                            const r = onView(box.setFromObject(s.group), area, viewW, viewH);
                            high = panes.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
                        }
                    }
                    attach(s, high);
                    ink ||= high;
                }
                // the link cable: down while the pointer's beside the console, on its port's side (which turns out), then between this console and the neighbour on
                // the plug's side (first the one whose port faces this console); drawn over a screen as a card is
                {
                    const port = PORTS[A.name], ok = !!port && open && spin === 1 && !browse && !switching && !working && !phase && !editing && fw === 0;
                    if (cable.out || ok || cable.state) {
                        const half = Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z - DRAG_Z), wide = half * camera.aspect, body = A.width / 2;
                        const topY = camera.position.y + half * (1 - (2 * lift) / viewH), gapW = wide - body, roomy = gapW > 0.5;
                        const twins = ROWS[activeK].twins, faces = side => PORTS[twins[guestOf(side)].P.name]?.side === -side;
                        if (cable.b.mode === 'sky') guestSide = faces(1) || !faces(-1) ? 1 : -1;
                        const plane = raycaster.ray.intersectPlane(dragPlane, at);
                        if (cable.held === cable.b && cable.b.mode === 'hand' && plane && Math.abs(at.x) > body * 0.8) guestSide = Math.sign(at.x);
                        const t = twins[guestOf(guestSide)];
                        if (t.group.visible) t.group.updateMatrixWorld(true);
                        t.lcd ??= t.twin.getObjectByName('screen');
                        if (t.led === undefined) { t.led = null; t.twin.traverse(o => { if (o.material?.name === 'lights') t.led = o.material; }); }
                        // (from the console's edge out, all its height; once in, it's left only well over the console, so it doesn't flicker)
                        const s = port?.side ?? -1;
                        linkNear = mouse && pointer.inside && !grab && !peeling && !wall.held && !wall.over && s * ndc.x * wide > (roomy ? body - (linkNear ? 0.75 : 0.15) : (linkNear ? 0.5 : 0.75) * wide);
                        cable.update(now, dt, {
                            ok, summon: linkNear, ray: plane, eye: camera.position,
                            view: { x: s * (roomy ? body + gapW * 0.42 : 0.78 * wide), top: topY, bottom: topY - (2 * half * viewSeen) / viewH, half: wide, tight: gapW < 1.6 },
                            front: port && { name: A.name, matrix: A.model.matrixWorld, size: A.device.scale.x, x: A.device.position.x, y: A.device.position.y, z: A.device.position.z + 0.75, w: A.width, h: A.openHeight },
                            guest: t.come > 0.3 ? { name: t.P.name, matrix: t.twin.matrixWorld, size: t.group.scale.x, screen: t.lcd, led: t.led, x: t.group.position.x, y: t.group.position.y, z: t.group.position.z + 0.95 * t.group.scale.x, w: t.P.width * t.group.scale.x, h: t.P.shutHeight * t.group.scale.x } : null,
                        });
                        const layer = lighted && cable.covers(panes, toPx, viewH) ? penScene : cardScene;
                        if (cable.group.parent !== layer) layer.add(cable.group);
                        ink ||= cable.out && layer === penScene;
                    }
                    plugHover = mouse && pointer.inside && !cable.held && cable.out ? plugUnder(false) : null;
                    if (cable.state !== linkSaid) { linkSaid = cable.state; L.onLink?.(linkSaid, guestOf(guestSide)); }
                }
                // (and the volume as it's set, beside it, for a moment)
                const inHand = stickers.find(o => o.state === 'held'), h = hint.current, volNow = A.volume && now - volAt < 1200;
                hintShown += ((inHand && !turned) || volNow ? 1 - hintShown : -hintShown) * (motion ? Math.min(1, dt * 10) : 1);
                if (h && (hintShown > 0.002 || h.style.opacity !== '0')) {
                    h.style.opacity = hintShown > 0.002 ? hintShown.toFixed(3) : '0';
                    if (volNow) {
                        const text = `Volume ${Math.round(vol * 100)}%`;
                        if (h.textContent !== text) h.textContent = text;
                        A.volume.getWorldPosition(tmp).project(camera);
                        h.style.transform = `translate(${((tmp.x + 1) / 2) * viewW + 30 * A.volSide}px, ${((1 - tmp.y) / 2) * viewH}px) translate(${A.volSide > 0 ? '0' : '-100%'}, -50%)`;
                    } else if (inHand) {
                        tmp.copy(inHand.pos).setY(inHand.pos.y - inHand.w * inHand.size * 0.62).project(camera);
                        h.style.transform = `translate(${((tmp.x + 1) / 2) * viewW}px, ${((1 - tmp.y) / 2) * viewH}px) translate(-50%, 0)`;
                    }
                }
                // the photos, on the wall: with the consoles as they are this frame
                {
                    const busy = browse || grab || peeling || cable.held || swipe || editing || hovered || stickerHover || plugHover;
                    if (!wall.held) { if (fine && pointer.inside && !busy) wall.point(raycaster, consoleUnder); else if (mouse) wall.point(raycaster, () => true); }
                    const deep = (camera.position.z + 0.75) / camera.position.z, half = Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z + 0.75);
                    const halfW = half * camera.aspect, top = camera.position.y + half * (1 - (2 * lift) / viewH), halfH = (half * viewSeen) / viewH;
                    wall.update(dt, {
                        photos: L.photos ?? [], labels: L.photoKeys, ray: raycaster, zoom, still: browse || switching, here: [activeK, current],
                        at: (k, i) => ({ x: around(k, i - rings[k].offset) * spacing * ROWS[k].pitch * zoom, y: (rowY[k] - rowYAt(row)) * zoom }),
                        toWall: (x, y) => ({ x: ((x / viewW) * 2 - 1) * halfW, y: camera.position.y + (1 - (2 * (y + (edge ? scrollY : 0))) / viewH) * half }),
                        view: { x: 0, y: top - halfH, w: halfW, h: halfH },
                        bodies: [[0, A.width / 2, A.openHeight / 2], ...(tall ? [[(A.openHeight + TALL) / 2, 0.85, TALL / 2]] : [])]
                            .map(([y, w, h]) => ({ x: 0, y: camera.position.y + (y - camera.position.y) * deep, w: w * deep, h: h * deep })),
                    });
                    ink ||= wall.inFront;
                }
                const wantCursor = wall.over && wall.over !== 'photo' ? 'pointer' : wall.over ? 'grab' : swipe || grab || peeling || volDrag || cable.held || wall.held ? 'grabbing' : browse || hovered || stickerHover || plugHover ? 'grab' : onVol ? 'ns-resize' : peekHover >= 0 || onSwitch ? 'pointer' : '';
                if (wantCursor !== cursor) el.style.cursor = cursor = wantCursor;

                // the head drops in every time the screen boots, then watches the pointer
                if (boot === 0) { drop = motion ? 3 : 0; fall = 0; }
                else if (motion) { fall = (fall - drop * 0.015) * 0.86; drop += fall; }
                const talk = motion && talking;
                // in the chat, half its size in the bottom left corner (the page keeps that strip, 60 of 320 px, clear),
                // turned to face the camera there (off the middle, the perspective would show it from the side)
                cornered += ((L.chatting ? 1 : 0) - cornered) * (motion ? Math.min(1, dt * 7) : 1);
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
                if (bgFrom === bgTo && L.backdrop !== bgTo) { bgTo = L.backdrop; sides(); }
                if (bgFrom !== bgTo) {
                    bgMix = motion ? Math.min(1, bgMix + dt / 1.5) : 1;
                    if (bgMix === 1) { bgFrom = bgTo; sides(); bgMix = 0; }
                }
                const bgM = bgMix * bgMix * (3 - 2 * bgMix);
                bgUniforms.uMix.value = bgM;
                bgUniforms.uFade.value = motion ? Math.min(1, bgUniforms.uFade.value + dt / 0.6) : 1;
                if (motion) {
                    // each layer's wave (speed) and palette cycle advance at the blended rates: a change of rate never jumps
                    const BA = bgUniforms.uLayA.value, BB = bgUniforms.uLayB.value, phase = bgUniforms.uPhase.value;
                    const step = (a, b) => dt * 0.35 * (a + (b - a) * bgM);
                    phase.x += step(BA[1].z, BB[1].z);
                    phase.y += step(BA[0].w, BB[0].w);
                    phase.z += step(BA[3].z, BB[3].z);
                    phase.w += step(BA[2].w, BB[2].w);
                }

                // on its way to /fireworks (or back from there): everything goes up out of the window, the backdrop turns cream
                camera.position.y = eyeY - (motion ? fw : 0) * strip;
                blit.material.uniforms.cream.value = fw;

                // editing the bubble, once it's up: what's under the veil keeps its last frame (the browser would blur
                // the whole window again for every new one); the bubble, on the top canvas, still draws
                const frozen = editing && now - editing.since > 450;
                if (!frozen) {
                    if (boot > 0 && ds) {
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
                    deviceOpen.value = A.lid ? THREE.MathUtils.clamp(A.lid.rotation.x / OPEN, 0, 1) : 0;
                    gl.render(wall.scene, camera);   // (behind all of it, at any depth)
                    gl.render(scene, camera);
                    gl.render(cardScene, camera);   // against the device's depth still in the buffer
                    // (the scene's world matrices were brought up to date by its render just above)
                    objs.bottom.matrixWorld.multiplyMatrices(cssUp, A.marks.bottom.mark.matrixWorld);
                    if (A.marks.top) objs.top.matrixWorld.multiplyMatrices(cssUp, A.marks.top.mark.matrixWorld);
                    cssCamera.copy(camera);
                    cssCamera.position.multiplyScalar(CSS_SCALE);
                    cssCamera.updateMatrixWorld();
                    css.render(cssScene, cssCamera);
                }

                if (ink || inked) pen.clear();
                if (ink) pen.render(penScene, camera);
                // empty, it's hidden: the browser would still lay a transparent window-sized layer over the page every frame
                if (ink !== inked) pen.domElement.style.visibility = ink ? '' : 'hidden';
                inked = ink;
            };

            cleanup = () => {
                cleanup = () => {};
                cancelAnimationFrame(raf);
                observer.disconnect();
                window.removeEventListener('resize', resize);
                window.removeEventListener('pointermove', onMove);
                for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'ds-press', 'dragover']) window.removeEventListener(type, stir);
                editing?.field.remove();
                window.removeEventListener('pointerdown', onDown, true);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
                window.removeEventListener('click', onClick, true);
                window.removeEventListener('wheel', onWheel);
                window.removeEventListener('wheel', onTurn, { capture: true });
                window.removeEventListener('touchmove', noPinch);
                window.removeEventListener('ds-press', onPress);
                document.documentElement.removeEventListener('mouseleave', onLeave);
                el.style.cursor = '';
                Object.values(objs).forEach(obj => obj.removeFromParent());
                [topEl, bottomEl].forEach((element, i) => {
                    element.removeAttribute('style');
                    element.removeAttribute('draggable');
                    element.firstElementChild.removeAttribute('style');
                    element.inert = false;
                    homes[i].appendChild(element);
                });
                cable.dispose();
                wall.dispose();
                rt.dispose();
                bgTarget.dispose();
                env.dispose();
                pmrem.dispose();
                gl.dispose();
                pen.dispose();
                el.replaceChildren();
            };

            // Before the first frame, while the page still says it's powering on: all of it gets ready on the GPU, so
            // nothing stalls the first time it's seen (the entrance, the colours beside, the carousel's rows, the cards
            // dealt in, a card over a screen, a sticker in hand, the cable). Compiled in the first frame they were in, the
            // shaders alone held it for a third of a second, and each thing's first frame after it for 50 to 150 ms.
            // The shaders first, all at once and off the main thread; then one frame of each canvas with everything in
            // it, shown or not, a pixel's worth (scissored): a thing's first draw sends its buffers and textures and has
            // the GPU build its pipeline. What the top canvas draws (the cards, the cable, the stickers) is lent to its
            // scene for both: a shader is compiled for a scene's lights
            const lent = new Map();
            const lend = draw => {
                for (const o of [...new Set([...dsCards, ...carts])].flatMap(c => [c.group, c.shadow]).concat(cable.group, stickers.map(st => st.group))) { lent.set(o, o.parent); penScene.add(o); }
                const out = draw();
                for (const [o, parent] of lent) parent ? parent.add(o) : o.removeFromParent();
                return out;
            };
            // (in a render target the shaders are others: no tone mapping, linear colours)
            const into = (target, draw) => { gl.setRenderTarget(target); const out = draw(); gl.setRenderTarget(null); return out; };
            await Promise.all([
                into(rt, () => gl.compileAsync(topScene, topCam)), into(bgTarget, () => gl.compileAsync(bgScene, bgCamera)),
                ...[blitScene, scene, cardScene].map(it => gl.compileAsync(it, camera)), lend(() => pen.compileAsync(penScene, camera)),
            ]).catch(() => {});
            if (disposed) return cleanup();   // (gone meanwhile)
            const bare = root => {
                const was = [];
                root.traverse(o => { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
                return () => { for (const [o, visible, culled] of was) { o.visible = visible; o.frustumCulled = culled; } };
            };
            const once = (r, root, eye) => { const back = bare(root); r.render(root, eye); back(); };
            into(rt, () => once(gl, topScene, topCam));
            into(bgTarget, () => once(gl, bgScene, bgCamera));
            for (const r of [gl, pen]) { r.setScissor(0, 0, 1, 1); r.setScissorTest(true); }
            for (const it of [blitScene, scene, cardScene]) once(gl, it, camera);
            lend(() => once(pen, penScene, camera));
            for (const r of [gl, pen]) { r.setScissorTest(false); r.clear(); }

            born = stirred = last = performance.now();
            raf = requestAnimationFrame(tick);
            onReady?.(true);
        })().catch(() => !disposed && onFail?.(true)); // onReady and onFail should be stable, e.g. state setters

        return () => { disposed = true; cleanup(); };
    }, [top, bottom, onReady, onFail]);

    // shut, the whole scene is the button that opens it. Over it, the consoles' names (placed by the tick, browsing only)
    return (
        <>
            <div ref={mount} inert={paused} className={`scene fixed inset-0 ${open ? '' : 'cursor-pointer'} ${paused ? 'invisible' : ''}`} />
            <div ref={labels} aria-hidden="true" className="scene pointer-events-none fixed inset-0 z-10 overflow-hidden">
                {kinds?.map(({ shells, shellNames }, k) => shellNames.map((name, i) => (
                    <span key={`${k}:${i}`} style={{ opacity: 0 }} className="pixel absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#6f757d] bg-white/90 px-3 py-1 text-[13px] text-[#3a4048] shadow-md transition-colors duration-200 [&.is-centred]:border-transparent [&.is-centred]:bg-[var(--ds-ink)] [&.is-centred]:text-white">
                        <span className="h-2.5 w-2.5 rounded-full border border-black/30" style={{ background: shells[i]?.body }} />
                        {name}
                    </span>
                )))}
                {/* how to turn a sticker in hand (placed by the tick; after the names, which the tick counts) */}
                <span ref={hint} style={{ opacity: 0 }} className="pixel absolute left-0 top-0 whitespace-nowrap rounded-full bg-white/90 px-3 py-1 text-[13px] text-[#3a4048] shadow-md" />
            </div>
        </>
    );
}
