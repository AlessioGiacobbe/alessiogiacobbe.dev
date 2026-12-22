# Doodle chat

One shared room where visitors post a short line of text and/or a small doodle (its strokes, ink or rainbow). A Cloudflare Durable Object
keeps the history (SQLite storage) and the sockets (WebSocket Hibernation API); `components/ChatSection.js` is the
view for the bottom screen. A doodle is looked at by a vision model before the others see it; its sender sees it as posted
all along, and a refused one stays that way (a review page for the admin).

| file | what |
| --- | --- |
| `src/chat.js` | `ChatRoom` (the Durable Object), `handleChat(request, env)` (the route), a default export for local dev only |
| `src/protocol.js` | limits, validation, doodle packing; shared with `components/ChatSection.js` |
| `strings.json` | en/it strings for the view (`chat.*`) |
| `check.mjs` | self-check of the validation (`npm run check`) |
| `smoke.mjs` | end-to-end check against `npm run dev` (`npm run smoke`, clears the local room) |
| `wrangler.jsonc` | **local dev only**: no routes, no custom domains, `workers_dev: false` |

## Run it locally

```sh
cd chat
npm install
printf 'CHAT_ADMIN_TOKEN=%s\n' "$(openssl rand -hex 24)" > .dev.vars   # gitignored (chat/.gitignore)
npm run dev      # wrangler dev --port 8788  ->  ws://localhost:8788/api/chat
npm run check    # validation self-check, no server needed
npm run smoke    # with dev running: two clients, broadcast, limits, bad frames, admin
```

## Wire format

`GET /api/chat` with `Upgrade: websocket`. Every frame is JSON text, except the keepalive: the client sends `ping`
and gets `pong`, answered by the runtime without waking the room.

Client to room, the only message:

```js
{ type: 'post', ref: 'lq3k9x', nick: 'Comet42', text: 'hi', doodle: null | [stroke, ...] }
```

Room to client:

```js
{ type: 'hello', cc, messages: [message, ...] }   // on connect: your country (or null), the history, oldest first
{ type: 'msg', message, ref? }                 // a new message to everyone; `ref` only to its sender (the ack). A doodle: to its sender's
                                               // sockets first, then to everyone once the model (or the admin) lets it through (the sender
                                               // gets it again: same id)
{ type: 'online', n }                          // open sockets, on every join and leave
{ type: 'error', code, ref, retry? }           // to the sender: 'rate' (retry: seconds) | 'nick' | 'empty' | 'rude' (word list, src/protocol.js) |
                                               // 'dupe' (the same post again) | 'invalid'
{ type: 'delete', id } / { type: 'clear' }     // admin actions
// message = { id, ts (ms), nick, text, doodle, cc }; ids only grow. cc: the sender's country, ISO 3166 alpha-2
// (Cloudflare's, from the IP, added by handleChat), or null
```

A doodle is the strokes that drew it, in order, on a 128x96 sheet: `{t, s, c, p}`, `t` 'p' pen | 'e' eraser, `s` the nib (1 2
for the pen, 4 8 for the eraser, in pixels), `c` 'i' ink | 'r' rainbow (pen only), `p` the points, three base64 characters
each (x 0-127 and y 0-95 in 14 bits), and `a`, `m` (optional, together): when the stroke started, in ms after the doodle's
first, and how long it took, so it replays at its own pace. `trace` in `src/protocol.js` draws it, the same on the page and in the room (a nib
stamped along the lines between the points, nothing on the first 12 rows, the hue turning along a rainbow stroke); the page
replays a newly arrived one stroke by stroke, as it was drawn (and the last three on connect). At most 256 strokes and
4000 points. One that leaves nothing drawn counts as
no doodle.

## Limits

All enforced in the room (`src/protocol.js`, top of `src/chat.js`); the page only mirrors them.

- Frame: text only, at most 24576 characters, valid JSON, `type: 'post'`. Anything else closes the socket
  (4000 malformed, 4009 binary/oversized).
- Text: one line, at most 120 UTF-16 units after cleaning (whitespace runs collapsed; control and format characters
  removed, e.g. bidi overrides and zero-width spaces, but not the emoji joiner; at most 2 combining marks in a row).
- Nickname: 2-16 characters of `A-Z a-z 0-9`, Latin-1 accented letters, space, `_ . -` (others dropped; no
  look-alike scripts).
- Doodle: exactly the format above (`parseDoodle`). A post needs text or a doodle.
- Per connection: 6 frames at once, then 1 every 2 s; past that the socket is closed (4008).
- Per client (all its sockets): a post at least 3 s after the previous one, at most 8 a minute (`error: 'rate'`),
  at most 8 open sockets (the 9th upgrade gets 429). Room: at most 256 sockets.
- "Client" is SHA-256 of a random salt + the IP (the /64 for IPv6), cut to 64 bits. The salt is replaced every UTC day,
  so old hashes can't be traced back. The hash lives in memory and in socket tags only.
  Posts per client are counted in memory: a hibernation (no events at all for ~10 s) forgets them, so one client can
  get at most about twice the per-minute limit.
- The same post (text and doodle) again from the same IP within 10 minutes: `error: 'dupe'`.
- Doodles kept back: at most 3 per IP and 30 in all; past that `error: 'rate'` (60 s), which doesn't say why.
- History: messages are kept for good; on connect you get the last 100 let through (and your own IP's kept-back ones). A
  sender's IP and user agent are forgotten after 7 days, on the next connect or post.
- Stored per message: id, time, nick, text, doodle, the sender's country (two letters, from Cloudflare), IP and user
  agent (for the admin only, on the review page, for every message: never sent to the room; gone with the message), and
  whether it's kept back.

## Admin

`CHAT_ADMIN_TOKEN` (at least 16 characters) as a Worker secret; without it the admin route is off. Compared in
constant time.

```sh
curl -X DELETE -H "Authorization: Bearer $CHAT_ADMIN_TOKEN" 'https://www.alessiogiacobbe.dev/api/chat?id=42'  # one message
curl -X DELETE -H "Authorization: Bearer $CHAT_ADMIN_TOKEN" 'https://www.alessiogiacobbe.dev/api/chat'        # everything
# -> {"deleted": n}; 401 without/with a wrong token, 400 on a bad id. Clients drop the message(s) live.
```

Message ids are in the socket's frames (devtools, Network, WS, `hello` / `msg`).

**Doodles.** A post with a doodle is stored `held` and sent only to its sender's sockets (and in the `hello` of that IP's
connections), so it looks posted to them. Then Gemma 4 on Workers AI (`@cf/google/gemma-4-26b-a4b-it`, the doodle as a PNG,
thinking off, a sentence on what it is and then the verdict: about a second, 4 neurons, `unsafeDoodle` in `src/chat.js`)
looks at it: SAFE and it's approved, a `msg` to everyone; UNSAFE, or no answer (no binding, error, 15 s, no verdict), and
it stays `held`: nobody else ever sees it, deleting it tells
nobody. The review page, `GET /api/chat?review=<id>&s=<sig>`, lists every message with who sent it (nick, country, IP, user
agent), the doodles kept back first, with a Delete button each and Approve on the kept-back ones (forms: `POST ?ok=<id>&s=<sig>`
approves and broadcasts it as a `msg`, `POST ?no=<id>&s=<sig>` deletes). `sig` is HMAC-SHA256 of `review:<id>` with the admin token, cut to 32 hex characters: a
link works for its own message only and never carries the token; id 0 opens the whole queue (the page's admin mode links
to it). Cost: 10,000 neurons a day are free on Workers Free, then $0.011 per 1,000: about 2,800 doodles a day free, then
4 cents a thousand.

The whole queue's page (id 0) also searches the past: a day of the last 30 (`POST ?past=0`), through the Durable Object's
point-in-time recovery (`pastOf`: the room goes back to noon UTC of that day, is read and returns to now, which drops the
sockets for some seconds), and puts back the messages picked there (`POST ?back=0`). Not under `wrangler dev`: it has no recovery.

From the site: open `https://www.alessiogiacobbe.dev/#admin=<token>` once on a device and the token is kept there (`ds-chat-admin` in
localStorage, taken off the URL); every message in the chat then has a delete button, and a tray button opens the review
page. A refused token is forgotten.

## Mounting it in the site's Worker

1. Root `wrangler.jsonc`, where the TODO is:

   ```jsonc
   "durable_objects": {
     "bindings": [{ "name": "CHAT_ROOM", "class_name": "ChatRoom" }]
   },
   "migrations": [{ "tag": "chat-v1", "new_sqlite_classes": ["ChatRoom"] }],
   ```

   `new_sqlite_classes`, not `new_classes`: SQLite storage is what the Free plan allows and what the code uses.
   If the root config already has migrations, append this one with a tag not used yet. Never rename or remove a tag
   once deployed.

2. `worker/index.js`:

   ```js
   import { handleChat } from '../chat/src/chat.js';
   export { ChatRoom } from '../chat/src/chat.js';   // the runtime looks the class up among the main module's exports
   ```

   and in `fetch`, after the apex redirect and before the language redirect and `env.ASSETS.fetch`:

   ```js
   if (url.pathname === '/api/chat') return handleChat(request, env);
   ```

   `run_worker_first: true` already keeps the assets from answering that path.

3. The secret, by hand: `npx wrangler secret put CHAT_ADMIN_TOKEN` (interactive prompt). For `wrangler dev` at the root
   put it in a root `.dev.vars`, and add `.dev.vars` to the root `.gitignore` first (it isn't there now).

## Wiring the view into the page

- `pages/index.js`: `import ChatSection from '../components/ChatSection';` and render it instead of the view's
  ScrollPane (it has its own, for the history, and fills the screen between the title bar and the icons):

  ```jsx
  {view === 'chat' ? <ChatSection t={t} /> : <ScrollPane key={view}>...</ScrollPane>}
  ```

  plus a menu panel that calls `go('chat')`.
- Strings: merge `strings.json`'s `en.chat` / `it.chat` objects into `locales/{en,it}/index.json` as `"chat"`. The page
  also needs `tabs.chat` (title bar) and a `talk.chat` array (the top screen's dialogue looks up `talk.<view>`).
- `url` prop: defaults to `ws(s)://<this host>/api/chat`. Under `vite` (dev) that host has no Worker: either pass
  `url={import.meta.env.DEV ? 'ws://localhost:8788/api/chat' : undefined}` or proxy it in `vite.config.js`:
  `server: { proxy: { '/api/chat': { target: 'ws://localhost:8788', ws: true } } }`.
- Keys: the page's keydown handler still sees typing in the chat's inputs (arrows press the d-pad, Esc goes back to
  the menu and drops the draft). Consider returning early when `e.target.closest('input, textarea')`.
- No `.ds-slot` in the view, on purpose: with one, the page's arrow keys would move the cursor instead of the caret.

## Open questions

- **Moderation.** Names and text go through a word list (`rude` in `src/protocol.js`, Italian and English), then Llama Guard 3
  on Workers AI (`unsafe` in `src/chat.js`, binding `AI` in the site's `wrangler.jsonc`; ~0.2 s, ~400 tokens a post, the free
  10,000 neurons a day cover ~550 posts). Doodles go to Gemma 4 instead (above). The post is given to it as an assistant's reply, or it reads threats between
  people as safe; it's weaker in Italian, so plain Italian threats are in the word list. Ignored categories: specialised
  advice, IP, elections, code. A model error, a timeout (2.5 s) or a used-up allowance lets the post through (fail open).
  Links aren't clickable. Left: an IP ban list; Turnstile on connect (a third-party script, so it was left out).
- **Who can connect.** Any origin, and any non-browser client. An `Origin` check in `handleChat` would stop other
  sites embedding the room (not scripts); it needs a list that includes the local dev origins.
- **Workers Free plan** (Durable Objects, per day, reset 00:00 UTC): 100,000 requests (each connect is one; incoming
  frames count 20:1; the ping auto-response isn't billed), 13,000 GB-s of duration (an idle hibernated room costs none),
  5M rows read, 100k rows written, 5 GB stored. A connect reads up to ~300 rows (prune + history); a post writes 1-2.
  The Worker's own 100,000 requests/day are shared with the site, which runs the Worker first on every request. Past a
  limit, calls fail until the reset: the page shows "Offline, retrying…".
- **Retention.** For good, with no cap (5 GB on the Free plan). IPs and user agents go after 7 days, but only when someone
  connects or posts: with no visitors they stay on disk (an alarm would clear them on time).
- **CGNAT.** Per-client limits are per IP, so people behind one carrier NAT share them (8 sockets, 8 posts a minute).
