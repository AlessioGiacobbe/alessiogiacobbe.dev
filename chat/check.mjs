// Self-check of the chat's validation (src/protocol.js): `npm run check`. Prints "ok" or throws.
import assert from 'node:assert/strict';
import { DOODLE_W, DOODLE_H, DOODLE_B64, MAX_TEXT, clientKey, packDoodle, parsePost, randomNick, unpackDoodle } from './src/protocol.js';

const blank = new Uint8Array(DOODLE_W * DOODLE_H);
const dot = blank.slice();
dot[0] = dot[DOODLE_W * DOODLE_H - 1] = dot[DOODLE_W + 5] = 1;
const doodle = packDoodle(dot);
const post = fields => parsePost({ type: 'post', nick: 'Comet42', ...fields });

// the format: fixed size, round trip, leftmost pixel in the high bit
assert.equal(doodle.length, DOODLE_B64);
assert.deepEqual(unpackDoodle(doodle), dot);
assert.equal(atob(doodle).charCodeAt(0), 0x80);

// accepted, and cleaned
assert.deepEqual(post({ text: '  hi\n\tthere ', ref: 'abc123' }), { post: { nick: 'Comet42', text: 'hi there', doodle: null }, ref: 'abc123' });
assert.deepEqual(post({ doodle }).post, { nick: 'Comet42', text: '', doodle });
assert.equal(post({ text: 'a‮b​c\u0000d' }).post.text, 'abcd');                  // bidi override, zero-width space, NUL
assert.equal(post({ text: '👩‍💻' }).post.text, '👩‍💻');                          // the joiner stays
assert.equal(post({ text: 'q́̂̃̄' }).post.text, 'q́̂');     // two marks at most
assert.equal(post({ text: 'x'.repeat(MAX_TEXT) }).post.text.length, MAX_TEXT);
assert.equal(post({ nick: ' <Niccolò> ', text: 'ciao' }).post.nick, 'Niccolò');
assert.equal(post({ text: 'hi', ref: '<bad ref>' }).ref, undefined);

// rejected
assert.equal(post({ text: 'x'.repeat(MAX_TEXT + 1) }).error, 'invalid');
assert.equal(post({ text: '   ' }).error, 'empty');
assert.equal(post({ doodle: packDoodle(blank) }).error, 'empty');                        // a blank page is no doodle
assert.equal(post({ doodle: doodle.slice(1) }).error, 'invalid');                        // wrong size
assert.equal(post({ doodle: `${doodle.slice(0, -4)}AA==` }).error, 'invalid');           // padding: not the format
assert.equal(post({ doodle: `${doodle.slice(0, -1)}!` }).error, 'invalid');              // not base64
assert.equal(post({ doodle: 42 }).error, 'invalid');
assert.equal(post({ text: ['hi'] }).error, 'invalid');
assert.equal(post({ nick: 'А', text: 'hi' }).error, 'nick');                             // Cyrillic only: nothing left
assert.equal(post({ nick: 'x'.repeat(17), text: 'hi' }).error, 'nick');
assert.equal(post({ nick: undefined, text: 'hi' }).error, 'invalid');
assert.equal(parsePost({ type: 'hello' }).error, 'invalid');
assert.equal(parsePost(null).error, 'invalid');

// words out: spellings that hide them, and words that only look like them
for (const text of ['cazzo', 'CAZZZZO', 'c.a.z.z.o', 'che cazzata', 'stronzò', 'sh1t', 'f u c k', 'motherfucker', 'vaffanculo', 'porco dio', 'porcodio', 'diocane', 'fuсk', 'ti ammazzo, so dove abiti', 'vi uccido tutti', 'ammazzati'])
    assert.equal(post({ text }).error, 'rude', text);
assert.equal(post({ nick: 'Stronzo', text: 'ciao' }).error, 'rude');
for (const text of ['culture e cultura', 'un cocktail', 'Niger', 'shiitake', 'che figata', 'Dickens', 'fire retardant', 'Scunthorpe', 'assistant', 'mercato', 'porca miseria', 'class', 'documento', 'e a casa', 'ammazza che bello', 'ti uccidono le tasse', 'ti ammazzano di lavoro'])
    assert.equal(post({ text }).error, undefined, text);

// a new visitor's name passes the room's own checks, in both languages
for (let i = 0; i < 300; i++) for (const lang of ['en', 'it']) assert.equal(post({ nick: randomNick(lang), text: 'hi' }).error, undefined);

// rate-limit keys: IPv4 as is, IPv6 by /64
assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
assert.equal(clientKey('2001:db8:1:2:aaaa::1'), '8193:3512:1:2::/64');
assert.equal(clientKey('2001:db8:1:2::ffff'), clientKey('2001:0db8:0001:0002:1:2:3:4'));
assert.equal(clientKey('::ffff:198.51.100.1'), '198.51.100.1');

console.log('ok');
