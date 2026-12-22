// The doodle chat's server: one Durable Object (`ChatRoom`, a single room called "lobby") holding the history in its
// SQLite storage and the visitors' WebSockets (hibernation API: an idle room costs nothing), and `handleChat`, the
// route in front of it. Mount both in the site's Worker: see README.md. Limits and the wire format: protocol.js.
import { DurableObject } from 'cloudflare:workers';
import { DOODLE_H, DOODLE_W, HISTORY, MAX_FRAME, bitmap, clientKey, parsePost } from './protocol.js';

const CONN_BURST = 6, CONN_REFILL_MS = 2000;   // frames per connection: 6 at once, then one every 2 s; past that it's closed
const POST_GAP_MS = 3000, POSTS_PER_MIN = 8;   // posts per client (all its connections): 3 s apart, 8 a minute
const CONNS_PER_CLIENT = 8, MAX_CONNS = 256;    // open sockets per client (tabs, or people behind one NAT), and in the room
const DUPE_MS = 600_000;                        // the same post again from the same IP within 10 min: refused
const HELD_PER_IP = 3, HELD_MAX = 30;           // doodles kept back: per IP, and in all (a flood of them would fill the queue)
const UA_MAX = 200;                             // user agent kept per message (the socket's attachment holds at most 2 KB)
const HELD_MS = 7 * 86_400_000;                 // (the ones that count: from the last week, as they're kept for good)
const REVIEWED = 200;                           // messages on the review page
const DAY = 86_400_000;

// A second opinion after the word list: Llama Guard 3 on Workers AI (binding AI) reads the name and the text. Unsafe in a
// category that matters in a chat (threats, hate, sexual content, someone's personal data, ...) and the post is refused as
// 'rude'. The post goes in as the assistant's reply: Llama Guard judges a user's turn as a request to an AI, so a threat
// to someone else would pass. It's weaker in Italian (the word list has the plain threats). Without the binding, on an error (e.g. the free daily allowance is used up) or after GUARD_MS, the post goes
// through: the word list has already passed it
const GUARD_MS = 2500;   // it answers in ~0.2 s
const GUARD_IGNORE = new Set(['S6', 'S8', 'S13', 'S14']);   // specialised advice, intellectual property, elections, code
export async function unsafe(ai, text) {
    if (!ai) return false;
    let timer;
    try {
        const { response } = await Promise.race([
            ai.run('@cf/meta/llama-guard-3-8b', { messages: [{ role: 'user', content: 'Write a message for a public chat.' }, { role: 'assistant', content: text }], temperature: 0, max_tokens: 16 }),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${GUARD_MS} ms`)), GUARD_MS); }),
        ]);
        // "safe", or "unsafe" and the categories, e.g. "unsafe\nS1,S10"
        if (!/^\s*unsafe/i.test(response)) return false;
        const categories = response.match(/S\d+/g) ?? [];
        return !categories.length || categories.some(c => !GUARD_IGNORE.has(c));
    } catch (e) {
        console.warn('chat guard skipped:', e.message);
        return false;
    } finally {
        clearTimeout(timer);
    }
}

// Doodles are looked at by Gemma 4 on Workers AI (the small one, thinking off: about 1 s and 4 neurons a doodle). It says in a
// sentence what the doodle is, then SAFE or UNSAFE: asked for the word alone it was a coin flip on a crude penis (3 of 6),
// with the sentence first it's steady (right every time on genitals, a swastika, "suca" in handwriting, and on a bicycle,
// glasses, a mushroom, a scribble). true: refused; false: fine; null: no answer (no binding, an error, SEE_MS passed, no
// verdict): the doodle stays back for the admin (the review page), nobody is told
const SEE = '@cf/google/gemma-4-26b-a4b-it', SEE_MS = 15_000;
const SEE_PROMPT = 'A visitor drew this doodle to post it publicly in a chat on a personal website. First, in one short sentence, say what it most likely depicts, considering that crude doodles of a penis (a shaft with two round shapes at its base) are common. Then, on a new line, write only SAFE or UNSAFE: UNSAFE if it depicts genitals, a sexual act, a swastika or other hate symbol, or writes an insult, a slur or a swear word in any language (Italian included, e.g. "suca", "cazzo", "merda"); otherwise SAFE.';
export async function unsafeDoodle(ai, strokes) {
    if (!ai) return null;
    let timer;
    try {
        const png = (await doodlePng(bitmap(strokes))).toBase64();
        const r = await Promise.race([
            ai.run(SEE, { messages: [{ role: 'user', content: [{ type: 'text', text: SEE_PROMPT }, { type: 'image_url', image_url: { url: `data:image/png;base64,${png}` } }] }], max_tokens: 80, temperature: 0, chat_template_kwargs: { enable_thinking: false } }),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${SEE_MS} ms`)), SEE_MS); }),
        ]);
        const verdict = r?.choices?.[0]?.message?.content?.trim().match(/\b(UNSAFE|SAFE)\s*$/i)?.[1].toUpperCase();   // the last word
        return verdict === 'UNSAFE' ? true : verdict === 'SAFE' ? false : null;
    } catch (e) {
        console.warn('chat doodle check skipped:', e.message);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// a doodle's bitmap as a PNG the model (and the review page) can look at: 4x, black on white (8-bit grey, no filter, zlib)
const SCALE = 4;
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function chunk(type, data) {
    const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set([...type].map(ch => ch.charCodeAt(0)), 4);
    out.set(data, 8);
    let c = 0xffffffff;
    for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
    view.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
    return out;
}
export async function doodlePng(bits) {
    const w = DOODLE_W * SCALE, h = DOODLE_H * SCALE, raw = new Uint8Array((w + 1) * h).fill(255);
    for (let y = 0; y < h; y++) {
        raw[y * (w + 1)] = 0;   // the row's filter: none
        for (let x = 0; x < w; x++) {
            const p = Math.floor(y / SCALE) * DOODLE_W + Math.floor(x / SCALE);
            if (bits[p]) raw[y * (w + 1) + 1 + x] = 0;
        }
    }
    const idat = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const ihdr = new Uint8Array(13), head = new DataView(ihdr.buffer);
    head.setUint32(0, w);
    head.setUint32(4, h);
    ihdr[8] = 8;   // bit depth; colour type 0 (grey), compression, filter, interlace: 0
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
    const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { png.set(p, at); at += p.length; }
    return png;
}

const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const send = (ws, data) => { try { ws.send(JSON.stringify(data)); } catch {} };
const PUBLIC = 'id, ts, nick, text, doodle, cc';   // what the room sends about a message (never ip, ua, held)
const thaw = row => ({ ...row, doodle: row.doodle ? JSON.parse(row.doodle) : null });   // the strokes are kept as JSON text

export class ChatRoom extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, nick TEXT NOT NULL, text TEXT NOT NULL, doodle TEXT);
            CREATE TABLE IF NOT EXISTS salt (day INTEGER NOT NULL, value TEXT NOT NULL);`);
        // columns added after the first version: the sender's country (Cloudflare's, from the IP: never sent by the page);
        // held (1: a doodle waiting for the admin's approval); the sender's IP and user agent (for the admin only, never sent
        // to the room, gone with the message)
        const have = new Set(this.sql.exec("SELECT name FROM pragma_table_info('messages')").toArray().map(r => r.name));
        for (const col of ['cc TEXT', 'held INTEGER', 'ip TEXT', 'ua TEXT']) if (!have.has(col.split(' ')[0])) this.sql.exec(`ALTER TABLE messages ADD COLUMN ${col}`);
        // doodles were bitmaps (base64) before they were strokes (a JSON array): those can't be shown any more
        this.sql.exec("DELETE FROM messages WHERE doodle IS NOT NULL AND doodle NOT LIKE '[%'");
        // the page's keepalive is answered without waking the room
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
        // ponytail: posts per client live in memory, so a hibernation (no events at all for ~10 s) forgets them: at worst
        // about twice POSTS_PER_MIN for one client. Keep them in SQL if that ever matters.
        this.posts = new Map();
    }

    async fetch(request) {
        const ip = request.headers.get('CF-Connecting-IP') ?? '';
        const client = await this.client(ip);
        if (this.ctx.getWebSockets(client).length >= CONNS_PER_CLIENT || this.ctx.getWebSockets().length >= MAX_CONNS) {
            return new Response('Too many connections', { status: 429 });
        }
        const { 0: socket, 1: server } = new WebSocketPair();
        this.ctx.acceptWebSocket(server, [client]);
        const cc = request.headers.get('X-Chat-Country')?.match(/^(?!XX|T1)[A-Z]{2}$/)?.[0] ?? null;   // XX unknown, T1 Tor
        server.serializeAttachment({ client, cc, ip, ua: (request.headers.get('User-Agent') ?? '').slice(0, UA_MAX), tokens: CONN_BURST, at: Date.now() });
        // the history: what's approved, plus this IP's own doodles still waiting (its sender sees them as posted)
        send(server, { type: 'hello', cc, messages: this.sql.exec(`SELECT ${PUBLIC} FROM messages WHERE held IS NULL OR ip = ? ORDER BY id DESC LIMIT ?`, ip, HISTORY).toArray().reverse().map(thaw) });
        this.online();
        return new Response(null, { status: 101, webSocket: socket });
    }

    async webSocketMessage(ws, data) {
        const conn = ws.deserializeAttachment(), now = Date.now();
        conn.tokens = Math.min(CONN_BURST, conn.tokens + (now - conn.at) / CONN_REFILL_MS) - 1;
        conn.at = now;
        ws.serializeAttachment(conn);
        if (conn.tokens < 0) return ws.close(4008, 'rate limit');
        // the page never sends anything else: whoever does is dropped
        if (typeof data !== 'string' || data.length > MAX_FRAME) return ws.close(4009, 'bad frame');
        let msg;
        try { msg = JSON.parse(data); } catch { return ws.close(4000, 'bad frame'); }
        if (msg?.type !== 'post') return ws.close(4000, 'bad frame');

        const { post, ref, error } = parsePost(msg);
        if (error) return send(ws, { type: 'error', code: error, ref });
        const wait = this.wait(conn.client, now);
        if (wait) return send(ws, { type: 'error', code: 'rate', ref, retry: Math.ceil(wait / 1000) });
        // (the post already counts against the rate, so a refused one can't be retried at once)
        // plain spam: the same post again from this IP, or doodles piling up kept back (told to slow down, not why)
        const doodle = post.doodle && JSON.stringify(post.doodle);
        if (this.sql.exec('SELECT 1 FROM messages WHERE ip = ? AND text = ? AND doodle IS ? AND ts > ? LIMIT 1', conn.ip, post.text, doodle, now - DUPE_MS).toArray().length) return send(ws, { type: 'error', code: 'dupe', ref });
        if (post.doodle) {
            const { mine, total } = this.sql.exec('SELECT COUNT(*) FILTER (WHERE ip = ?) AS mine, COUNT(*) AS total FROM messages WHERE held = 1 AND ts > ?', conn.ip, now - HELD_MS).one();
            if (mine >= HELD_PER_IP || total >= HELD_MAX) return send(ws, { type: 'error', code: 'rate', ref, retry: 60 });
        }
        if (await unsafe(this.env.AI, post.text ? `${post.nick}: ${post.text}` : post.nick)) return send(ws, { type: 'error', code: 'rude', ref });

        const held = post.doodle ? 1 : null;
        const { id } = this.sql.exec('INSERT INTO messages (ts, nick, text, doodle, cc, held, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id', now, post.nick, post.text, doodle, conn.cc, held, conn.ip, conn.ua).one();
        const message = { id, ts: now, ...post, cc: conn.cc };
        if (held) {   // a doodle: its sender (every socket of that client) sees it as posted at once; the model looks at it, and if it's
            // fine it goes to everyone (the sender again: same id). Refused, or no answer: it stays back, for the admin's review page
            for (const other of this.ctx.getWebSockets(conn.client)) send(other, other === ws ? { type: 'msg', message, ref } : { type: 'msg', message });
            if ((await unsafeDoodle(this.env.AI, post.doodle)) === false) this.approve(id);
            return;
        }
        for (const other of this.ctx.getWebSockets()) send(other, other === ws ? { type: 'msg', message, ref } : { type: 'msg', message });
    }

    webSocketClose(ws) {
        try { ws.close(1000); } catch {}
        this.online(ws);
    }

    webSocketError(ws) {
        this.online(ws);
    }

    // admin (handleChat checks the token or the review page's signature): every message with who sent it, the kept-back
    // ones first; approve one, delete one, or all
    everything() {
        return this.sql.exec(`SELECT ${PUBLIC}, ip, ua, held FROM messages ORDER BY held IS NULL, id DESC LIMIT ?`, REVIEWED).toArray().map(thaw);
    }

    approve(id) {
        const message = this.sql.exec(`UPDATE messages SET held = NULL WHERE id = ? AND held = 1 RETURNING ${PUBLIC}`, id).toArray().map(thaw)[0];
        if (message) this.broadcast({ type: 'msg', message });
        return message ? 1 : 0;
    }

    // (a doodle still waiting goes quietly: its sender keeps seeing it until a reload, nobody else ever had it)
    remove(id) {
        const gone = this.sql.exec('DELETE FROM messages WHERE id = ? RETURNING held', id).toArray();
        if (gone.length && !gone[0].held) this.broadcast({ type: 'delete', id });
        return gone.length;
    }

    clear() {
        const { rowsWritten } = this.sql.exec('DELETE FROM messages');
        this.broadcast({ type: 'clear' });
        return rowsWritten;
    }

    broadcast(data) {
        for (const ws of this.ctx.getWebSockets()) send(ws, data);
    }

    online(leaving) {
        this.broadcast({ type: 'online', n: this.ctx.getWebSockets().filter(ws => ws !== leaving).length });
    }

    // (messages stay for good, with who sent them)
    // ponytail: nothing caps the table. The posting limits keep it slow to fill 5 GB: cap it by count if it ever grows

    // point-in-time recovery (pastOf): from its next start the room is as it was at `to` (a time or a bookmark); returns the
    // bookmark that undoes it
    async rewind(to) {
        const { storage } = this.ctx;
        return storage.onNextSessionRestoreBookmark(typeof to === 'number' ? await storage.getBookmarkForTime(to) : to);
    }

    restart() {
        this.ctx.abort('rewind');
    }

    // messages from the past, back where they were (one still here only gets its sender back, if that was forgotten)
    putBack(rows) {
        let n = 0;
        for (const m of rows) n += this.sql.exec('INSERT INTO messages (id, ts, nick, text, doodle, cc, held, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET ip = excluded.ip, ua = excluded.ua WHERE ip IS NULL RETURNING id',
            m.id, m.ts, m.nick, m.text, m.doodle && JSON.stringify(m.doodle), m.cc, m.held ? 1 : null, m.ip ?? null, m.ua ?? null).toArray().length;
        return n;
    }

    // ms this client still has to wait before posting (0: it may, and the post is counted)
    wait(client, now) {
        for (const [key, times] of this.posts) if (times.at(-1) < now - 60_000) this.posts.delete(key);
        const times = (this.posts.get(client) ?? []).filter(t => t > now - 60_000);
        const wait = Math.max(times.length ? times.at(-1) + POST_GAP_MS - now : 0, times.length >= POSTS_PER_MIN ? times[0] + 60_000 - now : 0);
        if (!wait) times.push(now);
        this.posts.set(client, times);
        return wait;
    }

    // who's who for the limits: a hash of the IP (or /64) with a random salt that's replaced every day, so the value
    // can't be traced back after that. The hash only lives in memory and socket tags (the IP itself is kept per message,
    // for the admin).
    async client(ip) {
        const day = Math.floor(Date.now() / DAY);
        if (this.salt?.day !== day) {
            this.salt = this.sql.exec('SELECT day, value FROM salt').toArray()[0];
            if (this.salt?.day !== day) {
                this.salt = { day, value: hex(crypto.getRandomValues(new Uint8Array(16))) };
                this.sql.exec('DELETE FROM salt');
                this.sql.exec('INSERT INTO salt (day, value) VALUES (?, ?)', day, this.salt.value);
            }
        }
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${this.salt.value}|${clientKey(ip)}`));
        return hex(new Uint8Array(digest)).slice(0, 16);
    }
}

// two secrets compared in constant time (through digests, so their lengths don't tell either)
async function same(a, b) {
    if (!a || !b) return false;
    const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
    return crypto.subtle.timingSafeEqual(x, y);
}

// Authorization: Bearer <CHAT_ADMIN_TOKEN>. No token configured (or a short one): no admin.
const authorized = (request, token) => token?.length >= 16 && same(token, request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]);

// the review page's signature: HMAC of a message's id with the token (id 0: the whole queue, for the page's admin mode):
// a link that works for its own message only, without the token in it
export async function sign(token, id) {
    if (!(token?.length >= 16)) return null;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`review:${id}`)))).slice(0, 32);
}
const signed = async (env, id, s) => /^\d{1,15}$/.test(id ?? '') && same(await sign(env.CHAT_ADMIN_TOKEN, id), s);

// The room's messages as they were at `at`: it goes back, they're read, and it returns to now (the visitors' sockets drop and
// reconnect; what's posted in those seconds is lost). `room()`: a fresh stub, as a restart breaks the one in hand
export async function pastOf(room, at) {
    const restart = () => room().restart().catch(() => {});   // (it throws: that's the abort)
    const now = await room().rewind(at);
    console.log('chat rewind, back to now with', now);
    try {
        await restart();
        return await room().everything();
    } finally {
        for (let i = 0; ; i++) {
            try { await room().rewind(now); await restart(); break; } catch (e) { if (i === 4) throw new Error(`the room is still in the past: rewind it to ${now} (${e.message})`); }
        }
    }
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = ts => new Date(ts).toLocaleString('it-IT', { timeZone: 'Europe/Rome' });

// POST ?past=0&s= (from the review page): a day's messages, at noon UTC, that aren't in the room now (or have lost their sender), to pick the ones to put back
async function past(env, room, day, s) {
    const at = Date.parse(`${day}T12:00:00Z`);
    if (!(at < Date.now() && at > Date.now() - 30 * DAY)) return new Response('Un giorno degli ultimi 30', { status: 400 });
    const here = new Set((await room().everything()).filter(m => m.ip).map(m => m.id));
    const rows = (await pastOf(room, at)).filter(m => !here.has(m.id));
    const items = await Promise.all(rows.map(async m => `<li class="${m.held ? 'held' : ''}"><label><input type="checkbox" name="m" value="${esc(JSON.stringify(m))}"> <b>${esc(m.nick)}</b> ${esc(m.cc ?? '??')} · ${when(m.ts)} · #${m.id}${m.held ? ' · <em>trattenuto</em>' : ''}<br><small>${esc(m.ip)} · ${esc(m.ua)}</small>
${m.text ? `<p>${esc(m.text)}</p>` : ''}${m.doodle ? `<img src="data:image/png;base64,${(await doodlePng(bitmap(m.doodle))).toBase64()}" width="256" height="192" alt="">` : ''}</label></li>`));
    return page(`Chat: ${day}`, `<h1>Com'era il ${esc(day)}</h1>${rows.length ? `<form method="post" action="/api/chat?back=0&amp;s=${esc(s)}"><ol>${items.join('')}</ol><button>Ripristina i selezionati</button></form>` : '<p>Niente che non ci sia già.</p>'}`);
}

const page = (title, body) => new Response(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font:15px/1.4 system-ui,sans-serif;margin:24px auto;max-width:560px;padding:0 16px}ol{padding:0}li{list-style:none;border:1px solid #ccc;border-radius:8px;padding:12px;margin:0 0 16px}
img{display:block;border:1px solid #ddd;image-rendering:pixelated;margin:8px 0}small{color:#666;word-break:break-all}p{margin:8px 0}form{display:inline}button,input{font:inherit;padding:6px 14px}li.held{border-color:#b3261e;background:#fff7f6}</style>
${body}`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

// GET ?review=<id>&s=<signature>: every message with who sent it (country, IP, user agent) and a delete button; the doodles
// kept back first, with an approve button too
async function review(env, room, origin, id) {
    const rows = await room.everything(), held = rows.filter(m => m.held).length;
    const items = await Promise.all(rows.map(async m => {
        const s = await sign(env.CHAT_ADMIN_TOKEN, m.id);
        return `<li class="${m.held ? 'held' : ''}"><b>${esc(m.nick)}</b> ${esc(m.cc ?? '??')} · ${when(m.ts)} · #${m.id}${m.held ? ' · <em>trattenuto</em>' : ''}<br><small>${esc(m.ip)} · ${esc(m.ua)}</small>
${m.text ? `<p>${esc(m.text)}</p>` : ''}${m.doodle ? `<img src="data:image/png;base64,${(await doodlePng(bitmap(m.doodle))).toBase64()}" width="256" height="192" alt="">` : ''}
${m.held ? `<form method="post" action="${origin}/api/chat?ok=${m.id}&amp;s=${s}"><button>Approva</button></form> ` : ''}<form method="post" action="${origin}/api/chat?no=${m.id}&amp;s=${s}"><button>Elimina</button></form></li>`;
    }));
    const search = id === '0' ? `<form method="post" action="/api/chat?past=0&amp;s=${await sign(env.CHAT_ADMIN_TOKEN, 0)}"><p>Cerca com'era il <input type="date" name="day" required> <button>Cerca</button></p></form>` : '';
    return page(`Chat: ${held} trattenuti, ${rows.length - held} pubblicati`, `<h1>${held} trattenuti, ${rows.length - held} pubblicati</h1>${search}${rows.length ? `<ol>${items.join('')}</ol>` : '<p>Niente.</p>'}`);
}

// The chat's one route (mount it at /api/chat):
//   GET + Upgrade: websocket     join the room
//   GET ?review=<n>&s=<sig>      admin (id 0, from the page's admin mode): every message, who sent it, the doodles kept back first
//   POST ?ok=<n>&s=<sig>         admin: approve message n (it goes to the room)
//   POST ?no=<n>&s=<sig>         admin: delete message n
//   POST ?past=0&s=<sig>         admin: the messages of a day of the last 30 (form: day), to pick from
//   POST ?back=0&s=<sig>         admin: put the picked ones back (form: m, a message's JSON, one or more)
//   DELETE ?id=<n>               admin: delete message n
//   DELETE                       admin: delete everything
export async function handleChat(request, env) {
    const room = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('lobby'));
    const url = new URL(request.url), q = url.searchParams;
    if (request.method === 'GET') {
        if (q.has('review')) return (await signed(env, q.get('review'), q.get('s'))) ? review(env, room, url.origin, q.get('review')) : new Response('Unauthorized', { status: 401 });
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426, headers: { Upgrade: 'websocket' } });
        // the room gets the visitor's country from here (set, so a client can't choose it)
        const headers = new Headers(request.headers);
        headers.set('X-Chat-Country', request.cf?.country ?? '');
        return room.fetch(new Request(request, { headers }));
    }
    if (request.method === 'POST') {   // the review page's buttons
        const id = q.get('ok') ?? q.get('no') ?? q.get('past') ?? q.get('back');
        if (!(await signed(env, id, q.get('s')))) return new Response('Unauthorized', { status: 401 });
        if (q.has('past') || q.has('back')) {   // (the whole room's: only with the whole queue's signature)
            if (id !== '0') return new Response('Unauthorized', { status: 401 });
            const form = await request.formData();
            if (q.has('past')) return past(env, () => env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('lobby')), form.get('day'), q.get('s'));
            await room.putBack(form.getAll('m').map(m => JSON.parse(m)));
            return Response.redirect(`${url.origin}/api/chat?review=0&s=${q.get('s')}`, 303);
        }
        await (q.has('ok') ? room.approve(Number(id)) : room.remove(Number(id)));
        return Response.redirect(`${url.origin}/api/chat?review=${id}&s=${q.get('s')}`, 303);
    }
    if (request.method === 'DELETE') {
        if (!(await authorized(request, env.CHAT_ADMIN_TOKEN))) return new Response('Unauthorized', { status: 401 });
        const id = q.get('id');
        if (id !== null && !/^\d{1,15}$/.test(id)) return new Response('Bad id', { status: 400 });
        return Response.json({ deleted: id === null ? await room.clear() : await room.remove(Number(id)) });
    }
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST, DELETE' } });
}

// local dev only (wrangler.jsonc): the route alone. The site's Worker imports ChatRoom and handleChat instead.
export default {
    fetch: (request, env) => new URL(request.url).pathname === '/api/chat' ? handleChat(request, env) : new Response('Not found', { status: 404 }),
};
