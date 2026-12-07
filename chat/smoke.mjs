// End-to-end check against the local room: start `npm run dev`, then `npm run smoke`. It clears the room's history.
// Clients: history on connect, broadcast, rate limits, bad frames, a doodle held and approved, admin delete/clear with and
// without the token.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_FRAME, MAX_TEXT, encodePoints } from './src/protocol.js';

const URL_ = process.env.CHAT_URL ?? 'http://localhost:8788/api/chat';
const TOKEN = readFileSync(new URL('.dev.vars', import.meta.url), 'utf8').match(/^CHAT_ADMIN_TOKEN=(.+)$/m)[1].trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const admin = (query = '', token = TOKEN) => fetch(URL_ + query, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });

function join() {
    const ws = new WebSocket(URL_.replace(/^http/, 'ws'));
    const inbox = [], waiters = [];
    ws.onmessage = e => {
        const m = e.data === 'pong' ? { type: 'pong' } : JSON.parse(e.data);
        const w = waiters.findIndex(w => w.type === m.type);
        if (w >= 0) waiters.splice(w, 1)[0].resolve(m); else inbox.push(m);
    };
    const next = (type, ms = 3000) => {
        const i = inbox.findIndex(m => m.type === type);
        if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
        return new Promise((resolve, reject) => {
            const w = { type, resolve };
            waiters.push(w);
            setTimeout(() => { if (waiters.includes(w)) { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`no "${type}" within ${ms} ms`)); } }, ms);
        });
    };
    const closed = new Promise(r => ws.addEventListener('close', e => r(e.code)));
    const opened = new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('handshake refused')); });
    return { ws, next, closed, opened, post: m => ws.send(JSON.stringify({ type: 'post', nick: 'Smoke', ...m })) };
}
const step = (name, ok = true) => console.log(`${ok ? 'ok ' : 'FAIL'} ${name}`);

// plain GET, admin without/with a wrong token
assert.equal((await fetch(URL_)).status, 426); step('GET without Upgrade: 426');
assert.equal((await admin('', null)).status, 401); step('DELETE without token: 401');
assert.equal((await admin('', 'x'.repeat(48))).status, 401); step('DELETE with a wrong token: 401');
assert.equal((await admin('?id=abc')).status, 400); step('DELETE ?id=abc: 400');
assert.equal((await admin()).status, 200); step('DELETE with the token: history cleared');

// two clients: history on connect, broadcast
const a = join(), b = join();
await Promise.all([a.opened, b.opened]);
assert.deepEqual((await a.next('hello')).messages, []);
assert.deepEqual((await b.next('hello')).messages, []);
assert.ok((await b.next('online')).n >= 2); step('two clients: empty history on connect, online count');

a.post({ text: '  hello\nfrom A  ', ref: 'a1' });
const mine = await a.next('msg'), theirs = await b.next('msg');
assert.equal(mine.ref, 'a1');
assert.equal(theirs.ref, undefined);
assert.deepEqual(theirs.message, mine.message);
assert.equal(mine.message.text, 'hello from A');
assert.ok(!('client' in mine.message)); step('post broadcast to both, ref only to the sender, text cleaned');

// per-client limit: A and B are the same client here (same IP)
b.post({ text: 'too soon', ref: 'b1' });
const rate = await b.next('error');
assert.equal(rate.code, 'rate');
assert.equal(rate.ref, 'b1');
assert.ok(rate.retry >= 1); step(`second post within 3 s, other connection same IP: rate (retry ${rate.retry} s)`);

// malformed posts: error, connection kept
b.post({ text: 'x'.repeat(MAX_TEXT + 1) });
assert.equal((await b.next('error')).code, 'invalid');
b.post({ text: 'hi', nick: '<>' });
assert.equal((await b.next('error')).code, 'nick');
b.post({ text: ' ', doodle: [{ t: 'e', s: 4, c: 'i', p: encodePoints([[10, 20]]) }] });
assert.equal((await b.next('error')).code, 'empty');
step('too long / bad nick / empty: rejected with a reason');

// the same post again: refused
await sleep(3100);
a.post({ text: 'hello from A', ref: 'a2' });
assert.equal((await a.next('error')).code, 'dupe'); step('the same post again within 10 min: dupe');

// a doodle waits for the admin: its sender sees it as posted (A too: same IP), the review page (signed) lists it; approved,
// it goes to everyone, without the sender's IP or user agent
await sleep(3100);
const doodle = [{ t: 'p', s: 2, c: 'r', p: encodePoints([[10, 20], [100, 80], [60, 90]]) }, { t: 'e', s: 4, c: 'i', p: encodePoints([[60, 90]]) }];
b.post({ doodle, ref: 'b2' });
const held = await b.next('msg');
assert.equal(held.ref, 'b2');
assert.equal((await a.next('msg')).message.id, held.message.id); step('doodle: held, shown to its sender (and that IP) as posted');
const sig = async id => {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`review:${id}`)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
};
assert.equal((await fetch(`${URL_}?review=0&s=${'0'.repeat(32)}`)).status, 401); step('review page with a wrong signature: 401');
const page = await (await fetch(`${URL_}?review=0&s=${await sig(0)}`)).text();
const heldId = Number(page.match(/\?ok=(\d+)&/)[1]);
assert.ok(page.includes('data:image/png;base64,') && page.includes(' · node</small>') && page.includes('hello from A')); step('review page: the doodle waits there, with the user agent, and the posted message too');
assert.equal((await fetch(`${URL_}?ok=${heldId}&s=${await sig(0)}`, { method: 'POST', redirect: 'manual' })).status, 401); step("approve with another id's signature: 401");
assert.equal((await fetch(`${URL_}?ok=${heldId}&s=${await sig(heldId)}`, { method: 'POST', redirect: 'manual' })).status, 303);
const drawn = await a.next('msg');
await b.next('msg');
assert.equal(drawn.message.id, heldId);
assert.equal(heldId, held.message.id);
assert.ok(!('ip' in drawn.message) && !('ua' in drawn.message) && !('held' in drawn.message));
assert.deepEqual(drawn.message.doodle, doodle); step('approved: broadcast with its strokes, nothing private in it');

// a third client gets both, oldest first
const c = join();
await c.opened;
const history = (await c.next('hello')).messages;
assert.deepEqual(history.map(m => m.id), [mine.message.id, drawn.message.id]); step('late joiner: history in order');

// keepalive is answered
c.ws.send('ping');
await c.next('pong'); step('ping -> pong');

// bad frames close the socket
c.ws.send('x'.repeat(MAX_FRAME + 1));
assert.equal(await c.closed, 4009); step('oversized frame: closed 4009');
const d = join();
await d.opened;
d.ws.send('{not json');
assert.equal(await d.closed, 4000); step('malformed JSON: closed 4000');
const e = join();
await e.opened;
e.ws.send(new Uint8Array([1, 2, 3]));
assert.equal(await e.closed, 4009); step('binary frame: closed 4009');
const f = join();
await f.opened;
f.ws.send(JSON.stringify({ type: 'nope' }));
assert.equal(await f.closed, 4000); step('unknown type: closed 4000');

// per-connection flood: 6 frames at once are fine, the 7th closes it
const g = join();
await g.opened;
for (let i = 0; i < 7; i++) g.post({ text: `flood ${i}` });
assert.equal(await g.closed, 4008); step('7 frames at once: closed 4008');

// connections per client: A and B are open, six more fit, the ninth is refused
await sleep(200);
const more = Array.from({ length: 6 }, join);
await Promise.all(more.map(x => x.opened));
await assert.rejects(join().opened); step('9th connection from one client refused');
for (const x of more) x.ws.close();

// admin: delete one, then everything; clients hear about it
assert.deepEqual(await (await admin(`?id=${mine.message.id}`)).json(), { deleted: 1 });
assert.equal((await a.next('delete')).id, mine.message.id); step('admin delete one: broadcast');
assert.deepEqual(await (await admin()).json(), { deleted: 1 });
await a.next('clear');
await b.next('clear'); step('admin clear: broadcast');
a.ws.close();
b.ws.close();
await sleep(200);
const m = join();
await m.opened;
assert.deepEqual((await m.next('hello')).messages, []); step('after clear: empty history');
m.ws.close();
console.log('all ok');
process.exit(0);
