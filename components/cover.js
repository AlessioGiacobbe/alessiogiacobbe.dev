// a dropped game's box art, if it's a known game: its SHA-1 gives its name in No-Intro's list (libretro-database), and
// the name its picture in libretro's thumbnails, both on GitHub (open to any page). Only for a game dropped here, and
// straight from there: the site never stores or serves the art. A homebrew or a hack isn't listed: null, and its label
// keeps the look at it running (`peek`)
const RAW = 'https://raw.githubusercontent.com';
const SYSTEMS = { gb: 'Nintendo - Game Boy', gbc: 'Nintendo - Game Boy Color' };
const lists = {};   // system -> Promise<Map(SHA-1 -> name)>, fetched once a visit

const list = (system, signal) => (lists[system] ??= fetch(`${RAW}/libretro/libretro-database/master/metadat/no-intro/${encodeURIComponent(SYSTEMS[system])}.dat`, { signal })
    .then(r => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
    .then(text => {
        const names = new Map();
        for (const game of text.split('\ngame (').slice(1)) {
            const name = game.match(/name "([^"]+)"/)?.[1], sha1 = game.match(/sha1 ([0-9A-Fa-f]{40})/)?.[1];
            if (name && sha1) names.set(sha1.toUpperCase(), name);
        }
        return names;
    })
    .catch(e => { delete lists[system]; throw e; }));

// the picture under a name (characters a file can't have are _ there); a duplicate is a link to another file, which
// GitHub serves as the path it points to
const picture = async (url, signal) => {
    let r = await fetch(url, { signal });
    if (r.ok && !r.headers.get('content-type')?.startsWith('image/')) r = await fetch(new URL((await r.text()).trim(), url), { signal });
    if (!r.ok) return null;
    return createImageBitmap(await r.blob());
};

// a box's art as its cartridge's label has it: without the console's band down its left side, cut a little in from its
// straight edge (the column most of the box changes colour across, if most of it does); the badges at the bottom the
// label's shape crops (`gameFace`)
const trim = canvas => {
    const { width: W, height: H } = canvas, px = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    let left = 0, best = 0.6;
    for (let x = Math.round(W * 0.08); x < W * 0.35; x++) {
        let n = 0;
        for (let y = 0, a = (x - 1) * 4; y < H; y++, a += W * 4) {
            if (Math.abs(px[a] - px[a + 8]) + Math.abs(px[a + 1] - px[a + 9]) + Math.abs(px[a + 2] - px[a + 10]) > 30) n++;
        }
        if (n / H > best) { best = n / H; left = x; }
    }
    if (!left) return canvas;
    const x0 = left + Math.round(W * 0.012), cut = document.createElement('canvas');
    Object.assign(cut, { width: W - x0, height: H });
    cut.getContext('2d').drawImage(canvas, -x0, 0);
    return cut;
};

// at most `ms` for all of it (the cartridge waits for it)
export async function cover(rom, ms = 3000) {
    const signal = AbortSignal.timeout(ms), bytes = new Uint8Array(rom);
    const system = bytes[0x143] & 0x80 ? 'gbc' : 'gb';
    const [names, hash] = await Promise.all([list(system, signal), crypto.subtle.digest('SHA-1', bytes)]);
    const name = names.get([...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase());
    if (!name) return null;
    const file = name.replace(/[&*/:`<>?\\|"]/g, '_');
    const img = await picture(`${RAW}/libretro-thumbnails/${SYSTEMS[system].replace(/ /g, '_')}/master/Named_Boxarts/${encodeURIComponent(file)}.png`, signal);
    if (!img) return null;
    // on a canvas (the label reads its corner's colour), no bigger than the label needs
    const k = Math.min(1, 512 / Math.max(img.width, img.height)), canvas = document.createElement('canvas');
    Object.assign(canvas, { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    return trim(canvas);
}
