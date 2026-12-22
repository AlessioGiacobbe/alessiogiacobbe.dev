// A picture as the Game Boy's camera took it: its sensor's 128x112, the exposure set by the picture itself, edges
// sharpened (as the sensor did), then four shades through an ordered 4x4 dither. Pure: no DOM (scripts/check_gb_photo.mjs)
export const PHOTO = { w: 128, h: 112 };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// `rgba` (w x h) to shades, 0 the darkest .. 3 the lightest. `ae`, kept from one frame to the next, is the exposure: the
// black and white points and the gamma that brings the middle to mid grey, eased so the viewfinder doesn't flicker
export function develop(rgba, w, h, ae = {}) {
    const n = w * h, grey = new Float32Array(n), counts = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
        grey[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
        counts[Math.round(grey[i])]++;
    }
    const level = part => { let v = 0; for (let seen = counts[0]; seen < part * n && v < 255; seen += counts[++v]); return v; };
    const low = level(0.02), high = level(0.98), mid = level(0.5);
    // (a flat or dark scene is only stretched so far, or its noise would fill the picture)
    const span = Math.max(64, high - low), lo = Math.max(0, Math.min(low, high - span / 2));
    const m = Math.min(0.9, Math.max(0.1, (mid - lo) / span));
    const gamma = Math.min(1.4, Math.max(0.6, Math.log(0.5) / Math.log(m)));
    const ease = (key, to) => (ae[key] = ae[key] === undefined ? to : ae[key] + (to - ae[key]) * 0.2);
    ease('lo', lo); ease('span', span); ease('gamma', gamma);

    const shades = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, c = grey[i];
        const around = grey[y ? i - w : i] + grey[y < h - 1 ? i + w : i] + grey[x ? i - 1 : i] + grey[x < w - 1 ? i + 1 : i];
        const sharp = c + 0.5 * (4 * c - around);
        const v = Math.min(1, Math.max(0, (sharp - ae.lo) / ae.span)) ** ae.gamma;
        shades[i] = Math.min(3, Math.floor(v * 3 + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16));
    }
    return shades;
}

// left to right: the viewfinder's a mirror, the photo isn't
export const mirror = (shades, w) => shades.map((_, i) => shades[i - (i % w) + w - 1 - (i % w)]);
