// The doodle chat's limits and wire format, shared by the room (chat.js, server side) and the page
// (components/ChatSection.js). The server is the one that enforces them: the page only mirrors them.

// A doodle is the strokes that drew it, in order: [{t, s, c, p}, ...]. t: 'p' pen | 'e' eraser; s: the nib, 1 2 4 8 pixels
// (the pen 1-2, the eraser 4-8); c: 'i' ink | 'r' rainbow (the pen only); p: the points, each x (0-127) and y (0-95) packed
// in 14 bits as three base64 characters; a (optional, with m): when the stroke started, ms after the doodle's first, and m
// how long it took, so it can be replayed at its own pace. The page and the room draw it the same way (`trace`): a stroke
// stamps its nib along the lines between its points, below the sheet's first line (TOP), the hue turning as it goes when
// it's rainbow
export const DOODLE_W = 128;
export const DOODLE_H = 96;
export const TOP = 12;                  // the sheet's first line is for text: rows 0-11 aren't drawn on
export const MAX_STROKES = 256;
export const MAX_POINTS = 4000;         // in all (the page stops the pen there)
export const MAX_MS = 60_000;           // a stroke's start and length, at most
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export const encodePoints = pts => pts.map(([x, y]) => { const v = (x << 7) | y; return B64[v >> 12] + B64[(v >> 6) & 63] + B64[v & 63]; }).join('');
export function decodePoints(s) {
    const pts = [];
    for (let i = 0; i < s.length; i += 3) {
        const v = (B64.indexOf(s[i]) << 12) | (B64.indexOf(s[i + 1]) << 6) | B64.indexOf(s[i + 2]);
        pts.push([v >> 7, v & 127]);
    }
    return pts;
}

export const MAX_TEXT = 120;            // UTF-16 units, after cleaning
export const NICK_MIN = 2;
export const NICK_MAX = 16;
// a nickname is ASCII letters and digits, Latin-1 accented letters (no look-alike scripts), space, _ . -
export const NICK_CHARS = /[^A-Za-z0-9À-ÖØ-öø-ÿ _.-]/g;  // what's dropped
export const MAX_FRAME = 24576;         // characters in one WebSocket frame (a post with the fullest doodle is ~22k)
export const HISTORY = 100;             // the last ones, sent on connect (all are kept)
export const TTL = 7 * 24 * 3600 * 1000; // how long a sender's IP and user agent are kept

// one line of plain text: whitespace runs become one space; control and format characters go (bidi overrides,
// zero-width spaces...) except the zero-width joiner emoji need; at most two combining marks in a row
export const cleanText = s => s.normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/(?!‍)[\p{Cc}\p{Cf}]/gu, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .trim();

export const cleanNick = s => s.normalize('NFC').replace(NICK_CHARS, '').replace(/ +/g, ' ').trim();

// every pixel a stroke stamps, in drawing order: plot(x, y, on, hue), on false for the eraser, hue 0-359 along a rainbow
// stroke (null otherwise). Points `from` to `to` (exclusive), `k` the stamps made so far (where the hue is); returns k
export function trace(stroke, plot, from = 0, to = Infinity, k = 0) {
    const pts = decodePoints(stroke.p), n = stroke.s, off = -Math.floor(n / 2), on = stroke.t === 'p', rainbow = stroke.c === 'r';
    const stamp = (x, y) => {
        const hue = rainbow ? (k * 3) % 360 : null;
        k++;
        for (let j = Math.max(TOP, y + off); j < Math.min(DOODLE_H, y + off + n); j++) {
            for (let i = Math.max(0, x + off); i < Math.min(DOODLE_W, x + off + n); i++) plot(i, j, on, hue);
        }
    };
    const end = Math.min(to, pts.length);
    for (let q = Math.max(from, 0); q < end; q++) {
        if (q === 0) { stamp(...pts[0]); continue; }
        const [x0, y0] = pts[q - 1], [x, y] = pts[q], steps = Math.max(Math.abs(x - x0), Math.abs(y - y0), 1);
        for (let i = 1; i <= steps; i++) stamp(Math.round(x0 + ((x - x0) * i) / steps), Math.round(y0 + ((y - y0) * i) / steps));
    }
    return k;
}

// the doodle's pixels, stroke by stroke; `points` caps how many points are drawn (a doodle being drawn)
export function rasterize(strokes, plot, points = Infinity) {
    let left = points;
    for (const s of strokes) {
        if (left <= 0) break;
        const n = s.p.length / 3;
        trace(s, plot, 0, Math.min(n, left));
        left -= n;
    }
}

// the doodle as a 1-bit bitmap, row by row
export function bitmap(strokes) {
    const bits = new Uint8Array(DOODLE_W * DOODLE_H);
    rasterize(strokes, (x, y, on) => { bits[y * DOODLE_W + x] = on ? 1 : 0; });
    return bits;
}

const POINTS_RE = /^[A-Za-z0-9+/]+$/;
// the strokes as sent, checked and trimmed to {t, s, c, p} (and a, m when both are there and make sense): null for no
// doodle (none sent, or nothing left drawn), undefined for an invalid one
export function parseDoodle(d) {
    if (d === null || d === undefined) return null;
    if (!Array.isArray(d) || d.length > MAX_STROKES) return undefined;
    const strokes = [];
    let points = 0;
    for (const s of d) {
        if (!s || typeof s !== 'object' || !['p', 'e'].includes(s.t) || ![1, 2, 4, 8].includes(s.s) || !['i', 'r'].includes(s.c) || (s.t === 'e' && s.c === 'r')
            || typeof s.p !== 'string' || !s.p.length || s.p.length % 3 || !POINTS_RE.test(s.p)) return undefined;
        points += s.p.length / 3;
        if (points > MAX_POINTS || decodePoints(s.p).some(([x, y]) => x >= DOODLE_W || y >= DOODLE_H)) return undefined;
        const timed = Number.isInteger(s.a) && Number.isInteger(s.m) && s.a >= 0 && s.a <= MAX_MS && s.m >= 0 && s.m <= MAX_MS;
        strokes.push(timed ? { t: s.t, s: s.s, c: s.c, p: s.p, a: s.a, m: s.m } : { t: s.t, s: s.s, c: s.c, p: s.p });
    }
    return strokes.length && bitmap(strokes).some(Boolean) ? strokes : null;
}

// Words kept out of the room, Italian and English. Each is matched where a word starts (`*`: anywhere in one), may end
// the word (`$`), letters may repeat ("cazzzzo"), a space stands for any separators ("porco-dio", "porcodio").
// The text is read with accents off, leetspeak and Cyrillic look-alikes undone and spaced-out letters joined ("f.u.c.k").
// A list misses new spellings and drawings: Llama Guard reads the text after it (chat.js, `unsafe`), weaker in Italian, so
// the plain Italian threats are here too
const BLOCKED = [
    '*cazz', 'minchi', '*merd', 'stronz', 'puttan', 'troia$', 'troie$', 'zoccol', '*fancul', 'coglion', 'culo$', 'culi$', 'culone',
    'fica$', 'figa$', 'pompin', 'bocchin', 'froci', 'ricchion', 'negro$', 'negri$', 'mongoloid', 'bastard', 'incul',
    'porco dio', 'porca madonna', 'dio cane', 'dio porc', 'madonna puttan', 'porn',
    'ti ammazzo$', 'vi ammazzo$', 'ti uccido$', 'vi uccido$', 'ti sgozzo$', 'ammazzati$', 'ucciditi$', 'suicidati$',
    '*fuck', 'fck', 'shit$', 'shits$', 'shitty', 'shithead', 'bullshit', 'bitch', 'cunt', 'dick$', 'dickhead', 'cock$', 'cocksuck', 'pussy$', 'asshole', 'arsehole', 'whore',
    'slut', 'twat', 'wanker', 'nigger', 'nigga', 'faggot', 'fag$', 'retard$', 'retarded$', 'kike', 'spic$', 'chink$', 'tranny',
];
const BLOCKED_RE = new RegExp(BLOCKED.map(w => (w[0] === '*' ? '' : '(?<![a-z])') + [...w.replace('*', '')]
    .map(c => (c === '$' ? '(?![a-z])' : c === ' ' ? '[^a-z]*' : `${c}+`)).join('')).join('|'));
const LOOKALIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', к: 'k' };
export const rude = s => BLOCKED_RE.test(s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[013457@$!аеорсухік]/g, c => LOOKALIKE[c])
    .replace(/\b[a-z](?:[^a-z0-9]+[a-z]\b)+/g, m => m.replace(/[^a-z]/g, '')));

// a name for a new visitor, like "Curious Otter" / "Lontra Gentile" (adjectives that don't change with gender in
// Italian); always within NICK_MAX, and clean
const NAMES = {
    en: [['Curious', 'Sleepy', 'Brave', 'Jolly', 'Quiet', 'Lucky', 'Swift', 'Cosmic', 'Fuzzy', 'Sunny', 'Clever', 'Gentle', 'Witty', 'Calm', 'Merry', 'Shy'],
        ['Fox', 'Otter', 'Panda', 'Koala', 'Lynx', 'Heron', 'Gecko', 'Llama', 'Badger', 'Puffin', 'Owl', 'Moose', 'Raccoon', 'Turtle', 'Falcon', 'Squid']],
    it: [['Gentile', 'Veloce', 'Felice', 'Ribelle', 'Audace', 'Cortese', 'Vivace', 'Loquace', 'Tenace', 'Celeste', 'Sagace', 'Fedele'],
        ['Volpe', 'Lontra', 'Panda', 'Koala', 'Lince', 'Airone', 'Geco', 'Lama', 'Tasso', 'Gufo', 'Alce', 'Procione', 'Falco', 'Riccio', 'Delfino', 'Pinguino']],
};
const pick = list => list[Math.floor(Math.random() * list.length)];
export function randomNick(lang) {
    const [adjectives, animals] = NAMES[lang] ?? NAMES.en;
    for (;;) {
        const name = lang === 'it' ? `${pick(animals)} ${pick(adjectives)}` : `${pick(adjectives)} ${pick(animals)}`;
        if (name.length <= NICK_MAX) return name;
    }
}

// A client's post: {type: 'post', ref?, nick, text?, doodle?}. Returns {post: {nick, text, doodle}, ref} or {error, ref},
// error being 'invalid' (wrong shape, too long, bad doodle), 'nick', 'empty' or 'rude' (a word from the list). Unknown fields are ignored.
// The doodle comes back checked (`parseDoodle`), or null.
export function parsePost(m) {
    if (!m || typeof m !== 'object' || m.type !== 'post') return { error: 'invalid' };
    const ref = typeof m.ref === 'string' && /^[A-Za-z0-9]{1,16}$/.test(m.ref) ? m.ref : undefined;
    const { nick: rawNick, text: rawText = '', doodle: rawDoodle = null } = m;
    if (typeof rawNick !== 'string' || typeof rawText !== 'string') return { error: 'invalid', ref };

    const nick = cleanNick(rawNick);
    if (nick.length < NICK_MIN || nick.length > NICK_MAX) return { error: 'nick', ref };
    const text = cleanText(rawText);
    if (text.length > MAX_TEXT) return { error: 'invalid', ref };

    const doodle = parseDoodle(rawDoodle);
    if (doodle === undefined) return { error: 'invalid', ref };
    if (!text && !doodle) return { error: 'empty', ref };
    if (rude(nick) || rude(text)) return { error: 'rude', ref };
    return { post: { nick, text, doodle }, ref };
}

// what rate limits are keyed by (hashed with a salt before use, never stored): the IPv4 address, or the IPv6 /64,
// since one host usually holds a whole /64
export function clientKey(ip = '') {
    if (!ip.includes(':')) return ip;
    if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);   // IPv4-mapped
    const [head, tail] = ip.split('::');
    const a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
    const groups = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
    return `${groups.slice(0, 4).map(g => parseInt(g, 16) || 0).join(':')}::/64`;
}
