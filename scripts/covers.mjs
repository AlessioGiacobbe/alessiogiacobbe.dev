// The fireworks' labels for /fireworks: covers/*.png (cut out of photos of the packs, transparent round the edge) become
// public/covers/*.webp, cropped to the largest opaque rectangle inside each and at most 640px on the long side.
// Run from the repo's root: node scripts/covers.mjs
import { readdirSync, mkdirSync } from 'fs';
import sharp from 'sharp';

mkdirSync('public/covers', { recursive: true });
for (const file of readdirSync('covers').filter(f => f.endsWith('.png'))) {
    const { data, info: { width: W, height: H } } = await sharp(`covers/${file}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const clear = (x, y) => data[(y * W + x) * 4 + 3] < 250;
    // shrink the box from whichever side has the most see-through pixels on it, until none has any
    let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
    const count = side => {
        let n = 0;
        if (side === 'l' || side === 'r') for (let y = y0; y <= y1; y++) n += clear(side === 'l' ? x0 : x1, y);
        else for (let x = x0; x <= x1; x++) n += clear(x, side === 't' ? y0 : y1);
        return n;
    };
    for (;;) {
        const [side, n] = ['l', 'r', 't', 'b'].map(s => [s, count(s)]).sort((a, b) => b[1] - a[1])[0];
        if (!n) break;
        if (side === 'l') x0++; else if (side === 'r') x1--; else if (side === 't') y0++; else y1--;
    }
    const name = file.replace(/\.png$/, '');
    await sharp(`covers/${file}`).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
        .resize(640, 640, { fit: 'inside', withoutEnlargement: true }).removeAlpha().webp({ quality: 82 }).toFile(`public/covers/${name}.webp`);
    console.log(name, x1 - x0 + 1, y1 - y0 + 1);
}
