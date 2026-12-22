// The camera's image conversion, checked: node scripts/check_gb_photo.mjs
import assert from 'node:assert/strict';
import { develop, mirror, PHOTO } from '../components/gbPhoto.js';

const { w, h } = PHOTO;
const picture = f => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : f((i >> 2) % w, Math.floor((i >> 2) / w))));
const mean = (shades, from, to) => { let sum = 0, n = 0; shades.forEach((v, i) => { if (i % w >= from && i % w < to) { sum += v; n++; } }); return sum / n; };

// a ramp: black at one end, white at the other, always lighter on the way, all four shades used
const ramp = develop(picture(x => (x / (w - 1)) * 255), w, h);
assert.equal(ramp.length, w * h);
assert.deepEqual([...new Set(ramp)].sort(), [0, 1, 2, 3]);
const steps = [0, 1, 2, 3, 4, 5, 6, 7].map(k => mean(ramp, k * 16, k * 16 + 16));
assert(steps.every((v, k) => !k || v > steps[k - 1]), `${steps}`);
assert(steps[0] < 0.4 && steps[7] > 2.6, `${steps}`);
// a dim, low-contrast one is exposed up to the full range
assert.equal(Math.max(...develop(picture(x => 20 + (x / w) * 70), w, h)), 3);
// the exposure eases from frame to frame; extremes stay in range
const ae = {};
develop(picture(() => 0), w, h, ae);
const before = ae.lo;
assert(develop(picture(() => 255), w, h, ae).every(v => v <= 3));
assert(ae.lo > before && ae.lo < 200);
// the mirror: columns swapped, rows kept, twice is back
assert.deepEqual([...mirror(Uint8Array.of(0, 1, 2, 3, 2, 1), 3)], [2, 1, 0, 1, 2, 3]);
assert.deepEqual(mirror(mirror(ramp, w), w), ramp);
console.log('gbPhoto: ok');
