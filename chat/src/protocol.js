// The doodle chat's limits and wire format, shared by the room (chat.js, server side) and the page
// (components/ChatSection.js). The server is the one that enforces them: the page only mirrors them.

// a doodle is a fixed 128x96 1-bit bitmap: rows top to bottom, 8 pixels a byte, leftmost pixel in the high bit,
// sent as base64 (1536 bytes -> exactly 2048 characters, no padding)
export const DOODLE_W = 128;
export const DOODLE_H = 96;
const DOODLE_BYTES = (DOODLE_W * DOODLE_H) / 8;
export const DOODLE_B64 = (DOODLE_BYTES / 3) * 4;

export const MAX_TEXT = 120;            // UTF-16 units, after cleaning
export const NICK_MIN = 2;
export const NICK_MAX = 16;
// a nickname is ASCII letters and digits, Latin-1 accented letters (no look-alike scripts), space, _ . -
export const NICK_CHARS = /[^A-Za-z0-9À-ÖØ-öø-ÿ _.-]/g;  // what's dropped
export const MAX_FRAME = 4096;          // characters in one WebSocket frame (a post with a doodle is ~2.3k)
export const HISTORY = 100;             // messages kept
export const TTL = 7 * 24 * 3600 * 1000; // and for at most a week

// one line of plain text: whitespace runs become one space; control and format characters go (bidi overrides,
// zero-width spaces...) except the zero-width joiner emoji need; at most two combining marks in a row
export const cleanText = s => s.normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/(?!‍)[\p{Cc}\p{Cf}]/gu, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .trim();

export const cleanNick = s => s.normalize('NFC').replace(NICK_CHARS, '').replace(/ +/g, ' ').trim();

export function packDoodle(bits) {
    const bytes = new Uint8Array(DOODLE_BYTES);
    for (let i = 0; i < bits.length; i++) if (bits[i]) bytes[i >> 3] |= 0x80 >> (i & 7);
    return btoa(String.fromCharCode(...bytes));
}

export function unpackDoodle(b64) {
    const bin = atob(b64), bits = new Uint8Array(DOODLE_W * DOODLE_H);
    for (let i = 0; i < bits.length; i++) bits[i] = (bin.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
    return bits;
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
export function parsePost(m) {
    if (!m || typeof m !== 'object' || m.type !== 'post') return { error: 'invalid' };
    const ref = typeof m.ref === 'string' && /^[A-Za-z0-9]{1,16}$/.test(m.ref) ? m.ref : undefined;
    const { nick: rawNick, text: rawText = '', doodle: rawDoodle = null } = m;
    if (typeof rawNick !== 'string' || typeof rawText !== 'string' || (rawDoodle !== null && typeof rawDoodle !== 'string')) return { error: 'invalid', ref };

    const nick = cleanNick(rawNick);
    if (nick.length < NICK_MIN || nick.length > NICK_MAX) return { error: 'nick', ref };
    const text = cleanText(rawText);
    if (text.length > MAX_TEXT) return { error: 'invalid', ref };

    let doodle = rawDoodle || null;
    if (doodle) {
        if (doodle.length !== DOODLE_B64 || !/^[A-Za-z0-9+/]+$/.test(doodle)) return { error: 'invalid', ref };
        if (!/[^\0]/.test(atob(doodle))) doodle = null;   // a blank page is no doodle
    }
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
