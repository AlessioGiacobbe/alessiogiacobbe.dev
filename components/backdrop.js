// The room behind the console: animated backdrops in the manner of 16-bit battle screens, all original. Each is two layers
// of a procedural pattern mixed half and half; each layer's colour index cycles through a five-colour palette and its
// rows are shifted by a sine (sway: sideways, weave: alternate rows opposite ways, squash: up and down), on a coarse
// pixel grid. `room` is none: the CSS grid on <body> shows through. Handheld draws the chosen one, ThemesSection lists them.
const PATTERNS = { rings: 0, diamonds: 1, plasma: 2, stripes: 3, dots: 4, tiles: 5, spiral: 6, waves: 7, lattice: 8 };
const WARPS = { sway: 0, weave: 1, squash: 2 };

// amp: virtual pixels; freq: radians per row; speed: radians per second; cycle: palette steps per second
export const BACKDROPS = {
    tide: {
        palette: ['#0b1d4f', '#163e8c', '#2f7fd0', '#6fc3f0', '#c9f0ff'],
        layers: [
            { pattern: 'rings', warp: 'sway', amp: 8, freq: 0.05, speed: 1.2, cycle: 3, scale: 1 },
            { pattern: 'diamonds', warp: 'weave', amp: 4, freq: 0.09, speed: 2, cycle: 1.5, scale: 1 },
        ],
    },
    candy: {
        palette: ['#3b0a3f', '#a21caf', '#f472b6', '#fde047', '#fff7d6'],
        layers: [
            { pattern: 'diamonds', warp: 'weave', amp: 10, freq: 0.04, speed: 1.6, cycle: 2.5, scale: 1.5 },
            { pattern: 'dots', warp: 'sway', amp: 6, freq: 0.07, speed: 1, cycle: 1, scale: 1 },
        ],
    },
    lava: {
        palette: ['#1a0505', '#5c0f0a', '#b3261e', '#f97316', '#fde68a'],
        layers: [
            { pattern: 'plasma', warp: 'squash', amp: 10, freq: 0.03, speed: 1, cycle: 2, scale: 1 },
            { pattern: 'rings', warp: 'sway', amp: 5, freq: 0.08, speed: 2.2, cycle: 3, scale: 0.6 },
        ],
    },
    meadow: {
        palette: ['#052e16', '#166534', '#22c55e', '#a3e635', '#ecfccb'],
        layers: [
            { pattern: 'stripes', warp: 'weave', amp: 7, freq: 0.05, speed: 1.5, cycle: 2, scale: 1 },
            { pattern: 'tiles', warp: 'squash', amp: 4, freq: 0.1, speed: 1.2, cycle: 1, scale: 1 },
        ],
    },
    mint: {
        palette: ['#062a2a', '#0f766e', '#2dd4bf', '#99f6e4', '#f0fdfa'],
        layers: [
            { pattern: 'tiles', warp: 'sway', amp: 9, freq: 0.045, speed: 1.3, cycle: 2, scale: 1.5 },
            { pattern: 'rings', warp: 'weave', amp: 3, freq: 0.12, speed: 2.5, cycle: 2, scale: 1 },
        ],
    },
    void: {
        palette: ['#09021a', '#2e1065', '#6d28d9', '#22d3ee', '#1e1b4b'],
        layers: [
            { pattern: 'dots', warp: 'squash', amp: 8, freq: 0.04, speed: 0.8, cycle: 1.5, scale: 1.5 },
            { pattern: 'plasma', warp: 'sway', amp: 12, freq: 0.03, speed: 0.7, cycle: 2.5, scale: 1 },
        ],
    },
    dusk: {
        palette: ['#1e1033', '#5b2163', '#c2410c', '#fb923c', '#fde3c4'],
        layers: [
            { pattern: 'waves', warp: 'sway', amp: 6, freq: 0.06, speed: 1.1, cycle: 1.5, scale: 1 },
            { pattern: 'stripes', warp: 'squash', amp: 5, freq: 0.05, speed: 0.9, cycle: 1, scale: 1.5 },
        ],
    },
    frost: {
        palette: ['#0c2235', '#1d5f86', '#67b7dc', '#c8ecfa', '#ffffff'],
        layers: [
            { pattern: 'lattice', warp: 'weave', amp: 5, freq: 0.07, speed: 1.4, cycle: 1.5, scale: 1 },
            { pattern: 'diamonds', warp: 'squash', amp: 6, freq: 0.04, speed: 0.8, cycle: 1, scale: 1.5 },
        ],
    },
    ember: {
        palette: ['#120404', '#4a0d0d', '#9a1b12', '#e8590c', '#ffd166'],
        layers: [
            { pattern: 'spiral', warp: 'sway', amp: 7, freq: 0.05, speed: 1.3, cycle: 2.5, scale: 1 },
            { pattern: 'plasma', warp: 'weave', amp: 4, freq: 0.1, speed: 1.8, cycle: 1.5, scale: 0.6 },
        ],
    },
    bubblegum: {
        palette: ['#3d0b2e', '#be185d', '#f9a8d4', '#5eead4', '#f0fdfa'],
        layers: [
            { pattern: 'dots', warp: 'weave', amp: 6, freq: 0.06, speed: 1.2, cycle: 2, scale: 1 },
            { pattern: 'waves', warp: 'sway', amp: 8, freq: 0.04, speed: 0.9, cycle: 1.5, scale: 1.5 },
        ],
    },
    moss: {
        palette: ['#1c1a0b', '#3f4a12', '#6b7f1f', '#b5a642', '#efe7b5'],
        layers: [
            { pattern: 'tiles', warp: 'squash', amp: 6, freq: 0.05, speed: 1, cycle: 1, scale: 1 },
            { pattern: 'lattice', warp: 'sway', amp: 5, freq: 0.08, speed: 1.5, cycle: 2, scale: 1.5 },
        ],
    },
    abyss: {
        palette: ['#02060f', '#0b2545', '#13315c', '#1b998b', '#8de4d6'],
        layers: [
            { pattern: 'spiral', warp: 'squash', amp: 9, freq: 0.035, speed: 0.7, cycle: 1.5, scale: 1.5 },
            { pattern: 'stripes', warp: 'weave', amp: 4, freq: 0.09, speed: 1.6, cycle: 2, scale: 1 },
        ],
    },
    sunburst: {
        palette: ['#3b1d00', '#a16207', '#facc15', '#fef08a', '#fffbeb'],
        layers: [
            { pattern: 'spiral', warp: 'weave', amp: 6, freq: 0.06, speed: 1.5, cycle: 3, scale: 1 },
            { pattern: 'rings', warp: 'sway', amp: 7, freq: 0.04, speed: 1, cycle: 1.5, scale: 1.5 },
        ],
    },
    room: null,
};
export const DEFAULT_BACKDROP = 'tide';

// the swatch in the themes view: the palette as bands
export const backdropSwatch = name => {
    const palette = BACKDROPS[name]?.palette;
    return palette ? `linear-gradient(90deg, ${palette.join(', ')})` : 'linear-gradient(#f4f6f9, #d9e0ea)';
};

// a backdrop as the shader's values: palette as 0..1 sRGB triples, each layer as two vec4s (pattern, warp, scale, cycle),
// (amp, freq, speed, 0). `room` has nothing to draw (alpha 0) and borrows `other`'s pattern, so going to or from it is a fade
export function backdropValues(name, other) {
    const preset = BACKDROPS[name] ?? BACKDROPS[other];
    const palette = (preset?.palette ?? Array(5).fill('#000000')).map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));
    const layers = (preset?.layers ?? [{}, {}]).flatMap(l => [
        [PATTERNS[l.pattern] ?? 0, WARPS[l.warp] ?? 0, l.scale ?? 1, l.cycle ?? 0],
        [l.amp ?? 0, l.freq ?? 0, l.speed ?? 0, 0],
    ]);
    return { palette, layers, alpha: BACKDROPS[name] ? 1 : 0 };
}

export const BACKDROP_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

// A morphs into B as uMix goes 0 to 1: not a cross-fade of two pictures but one picture whose shapes (the pattern fields),
// warps, sizes and palette are blended, so the bands flow from one backdrop into the next. uPhase holds each layer's wave
// and palette-cycle phase (layer 0 in xy, layer 1 in zw), advanced by Handheld at the blended speeds so they never jump.
// uFade brings the whole thing in on load. Kept quiet behind the console: the palette pulled towards its own average
// (an eighth of its contrast in the middle of the view, a fifth at the edges) and 40% of the way to grey
export const BACKDROP_FRAGMENT = `
uniform float uMix, uFade, uPixel, uAlphaA, uAlphaB;
uniform vec2 uSize;
uniform vec3 uPalA[5], uPalB[5];
uniform vec4 uLayA[4], uLayB[4], uPhase;

float pattern(int kind, vec2 p) {
    if (kind == 0) return length(p) / 9.0;
    if (kind == 1) { vec2 q = abs(fract(p / 32.0) - 0.5); return (q.x + q.y) * 7.0; }
    if (kind == 2) return (sin(p.x / 11.0) + sin(p.y / 7.0) + sin((p.x + p.y) / 15.0) + 3.0) * 1.3;
    if (kind == 3) return (p.x + p.y) / 10.0;
    if (kind == 4) { vec2 q = fract(p / 24.0) - 0.5; return length(q) * 9.0 + mod(floor(p.x / 24.0) + floor(p.y / 24.0), 2.0) * 2.5; }
    // spiral: a full turn is ten palette steps, so the arms meet without a seam
    if (kind == 6) return atan(p.y, p.x) * 1.5915 + length(p) / 14.0;
    if (kind == 7) return sin(p.x / 13.0) * 1.8 + p.y / 9.0;
    if (kind == 8) { vec2 q = abs(fract(p / 20.0) - 0.5); return min(q.x, q.y) * 14.0 + floor(p.y / 20.0); }
    vec2 t = floor(p / 16.0);
    return mod(t.x + t.y, 2.0) * 2.0 + mod(t.x, 3.0);
}

// sway: sideways, weave: alternate rows opposite ways, squash: up and down
vec2 warp(float kind, float shift, float y) {
    if (kind < 0.5) return vec2(shift, 0.0);
    if (kind < 1.5) return vec2(mod(y, 2.0) < 1.0 ? shift : -shift, 0.0);
    return vec2(0.0, shift);
}

// one layer's palette index at p, between its A and B settings
float layer(vec4 a, vec4 a2, vec4 b, vec4 b2, vec2 phase, vec2 p) {
    float shift = mix(a2.x, b2.x, uMix) * sin(mix(a2.y, b2.y, uMix) * p.y + phase.x);
    p += mix(warp(a.y, shift, p.y), warp(b.y, shift, p.y), uMix);
    p = floor(p / mix(a.z, b.z, uMix));
    return floor(mix(pattern(int(a.x + 0.5), p), pattern(int(b.x + 0.5), p), uMix) + phase.y);
}

void main() {
    vec2 p = floor(gl_FragCoord.xy / uPixel) - floor(uSize / uPixel * 0.5);
    vec2 c = gl_FragCoord.xy / uSize - 0.5;
    vec3 pal[5];
    vec3 mean = vec3(0.0);
    for (int i = 0; i < 5; i++) { pal[i] = mix(uPalA[i], uPalB[i], uMix); mean += pal[i] / 5.0; }
    vec3 col = mix(pal[int(mod(layer(uLayA[0], uLayA[1], uLayB[0], uLayB[1], uPhase.xy, p), 5.0))],
                   pal[int(mod(layer(uLayA[2], uLayA[3], uLayB[2], uLayB[3], uPhase.zw, p), 5.0))], 0.5);
    col = mix(mean, col, mix(0.12, 0.2, smoothstep(0.25, 0.75, length(c * vec2(uSize.x / uSize.y, 1.0)))));
    col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), 0.4);
    float alpha = mix(uAlphaA, uAlphaB, uMix) * uFade;
    // premultiplied, for the transparent canvas
    gl_FragColor = vec4(col * alpha, alpha);
}
`;
