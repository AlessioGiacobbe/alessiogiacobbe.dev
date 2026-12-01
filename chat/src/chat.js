// The doodle chat's server: one Durable Object (`ChatRoom`, a single room called "lobby") holding the history in its
// SQLite storage and the visitors' WebSockets (hibernation API: an idle room costs nothing), and `handleChat`, the
// route in front of it. Mount both in the site's Worker: see README.md. Limits and the wire format: protocol.js.
import { DurableObject } from 'cloudflare:workers';
import { HISTORY, MAX_FRAME, TTL, clientKey, parsePost } from './protocol.js';

const CONN_BURST = 6, CONN_REFILL_MS = 2000;   // frames per connection: 6 at once, then one every 2 s; past that it's closed
const POST_GAP_MS = 3000, POSTS_PER_MIN = 8;   // posts per client (all its connections): 3 s apart, 8 a minute
const CONNS_PER_CLIENT = 8, MAX_CONNS = 256;    // open sockets per client (tabs, or people behind one NAT), and in the room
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

const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const send = (ws, data) => { try { ws.send(JSON.stringify(data)); } catch {} };

export class ChatRoom extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.sql = ctx.storage.sql;
        this.sql.exec(`CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, nick TEXT NOT NULL, text TEXT NOT NULL, doodle TEXT);
            CREATE TABLE IF NOT EXISTS salt (day INTEGER NOT NULL, value TEXT NOT NULL);`);
        // the sender's country (Cloudflare's, from the IP: never sent by the page), added after the first version
        if (!this.sql.exec("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'cc'").toArray().length) this.sql.exec('ALTER TABLE messages ADD COLUMN cc TEXT');
        // the page's keepalive is answered without waking the room
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
        // ponytail: posts per client live in memory, so a hibernation (no events at all for ~10 s) forgets them: at worst
        // about twice POSTS_PER_MIN for one client. Keep them in SQL if that ever matters.
        this.posts = new Map();
    }

    async fetch(request) {
        const client = await this.client(request.headers.get('CF-Connecting-IP') ?? '');
        if (this.ctx.getWebSockets(client).length >= CONNS_PER_CLIENT || this.ctx.getWebSockets().length >= MAX_CONNS) {
            return new Response('Too many connections', { status: 429 });
        }
        const { 0: socket, 1: server } = new WebSocketPair();
        this.ctx.acceptWebSocket(server, [client]);
        const cc = request.headers.get('X-Chat-Country')?.match(/^(?!XX|T1)[A-Z]{2}$/)?.[0] ?? null;   // XX unknown, T1 Tor
        server.serializeAttachment({ client, cc, tokens: CONN_BURST, at: Date.now() });
        this.prune();
        send(server, { type: 'hello', cc, messages: this.sql.exec('SELECT id, ts, nick, text, doodle, cc FROM messages ORDER BY id').toArray() });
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
        if (await unsafe(this.env.AI, post.text ? `${post.nick}: ${post.text}` : post.nick)) return send(ws, { type: 'error', code: 'rude', ref });

        const { id } = this.sql.exec('INSERT INTO messages (ts, nick, text, doodle, cc) VALUES (?, ?, ?, ?, ?) RETURNING id', now, post.nick, post.text, post.doodle, conn.cc).one();
        this.prune(now);
        const message = { id, ts: now, ...post, cc: conn.cc };
        for (const other of this.ctx.getWebSockets()) send(other, other === ws ? { type: 'msg', message, ref } : { type: 'msg', message });
    }

    webSocketClose(ws) {
        try { ws.close(1000); } catch {}
        this.online(ws);
    }

    webSocketError(ws) {
        this.online(ws);
    }

    // admin (handleChat checks the token): delete one message, or all of them
    remove(id) {
        const { rowsWritten } = this.sql.exec('DELETE FROM messages WHERE id = ?', id);
        this.broadcast({ type: 'delete', id });
        return rowsWritten;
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

    // the last HISTORY messages from the last TTL
    prune(now = Date.now()) {
        this.sql.exec('DELETE FROM messages WHERE ts < ? OR id <= (SELECT id FROM messages ORDER BY id DESC LIMIT 1 OFFSET ?)', now - TTL, HISTORY);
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
    // can't be traced back after that. The IP itself is never stored, the hash only lives in memory and socket tags.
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

// Authorization: Bearer <CHAT_ADMIN_TOKEN>, compared in constant time. No token configured (or a short one): no admin.
async function authorized(request, token) {
    const given = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!token || token.length < 16 || !given) return false;
    const [a, b] = await Promise.all([token, given].map(s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
    return crypto.subtle.timingSafeEqual(a, b);
}

// The chat's one route (mount it at /api/chat):
//   GET + Upgrade: websocket   join the room
//   DELETE ?id=<n>             admin: delete message n
//   DELETE                     admin: delete everything
export async function handleChat(request, env) {
    const room = env.CHAT_ROOM.get(env.CHAT_ROOM.idFromName('lobby'));
    if (request.method === 'GET') {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426, headers: { Upgrade: 'websocket' } });
        // the room gets the visitor's country from here (set, so a client can't choose it)
        const headers = new Headers(request.headers);
        headers.set('X-Chat-Country', request.cf?.country ?? '');
        return room.fetch(new Request(request, { headers }));
    }
    if (request.method === 'DELETE') {
        if (!(await authorized(request, env.CHAT_ADMIN_TOKEN))) return new Response('Unauthorized', { status: 401 });
        const id = new URL(request.url).searchParams.get('id');
        if (id !== null && !/^\d{1,15}$/.test(id)) return new Response('Bad id', { status: 400 });
        return Response.json({ deleted: id === null ? await room.clear() : await room.remove(Number(id)) });
    }
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, DELETE' } });
}

// local dev only (wrangler.jsonc): the route alone. The site's Worker imports ChatRoom and handleChat instead.
export default {
    fetch: (request, env) => new URL(request.url).pathname === '/api/chat' ? handleChat(request, env) : new Response('Not found', { status: 404 }),
};
