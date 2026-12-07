// Self-check of the chat's validation (src/protocol.js): `npm run check`. Prints "ok" or throws.
import assert from 'node:assert/strict';
import { DOODLE_W, MAX_POINTS, MAX_TEXT, bitmap, clientKey, decodePoints, encodePoints, parsePost, randomNick } from './src/protocol.js';

const line = { t: 'p', s: 1, c: 'i', p: encodePoints([[0, 20], [127, 95]]) };
const doodle = [line];
const post = fields => parsePost({ type: 'post', nick: 'Comet42', ...fields });

// the points: three characters each, round trip, the corners
assert.equal(encodePoints([[127, 95]]).length, 3);
assert.deepEqual(decodePoints(encodePoints([[0, 0], [127, 95], [64, 12]])), [[0, 0], [127, 95], [64, 12]]);
// drawing: a line's ends are inked, nothing above the first line, the eraser takes ink off
const bits = bitmap(doodle);
assert.equal(bits[20 * DOODLE_W], 1);
assert.equal(bits[95 * DOODLE_W + 127], 1);
assert.ok(bits.slice(0, 12 * DOODLE_W).every(b => !b));
assert.equal(bitmap([line, { t: 'e', s: 8, c: 'i', p: encodePoints([[0, 20]]) }])[20 * DOODLE_W], 0);

// accepted, and cleaned
assert.deepEqual(post({ text: '  hi\n\tthere ', ref: 'abc123' }), { post: { nick: 'Comet42', text: 'hi there', doodle: null }, ref: 'abc123' });
assert.deepEqual(post({ doodle }).post, { nick: 'Comet42', text: '', doodle });
assert.deepEqual(post({ doodle: [{ ...line, a: 10, m: 500, z: 1 }] }).post.doodle, [{ ...line, a: 10, m: 500 }]);   // its timing kept, the rest not
assert.deepEqual(post({ doodle: [{ ...line, a: -1, m: 500 }] }).post.doodle, doodle);                           // timing that makes no sense: dropped
assert.equal(post({ text: 'a‮b​c\u0000d' }).post.text, 'abcd');                  // bidi override, zero-width space, NUL
assert.equal(post({ text: '👩‍💻' }).post.text, '👩‍💻');                          // the joiner stays
assert.equal(post({ text: 'q́̂̃̄' }).post.text, 'q́̂');     // two marks at most
assert.equal(post({ text: 'x'.repeat(MAX_TEXT) }).post.text.length, MAX_TEXT);
assert.equal(post({ nick: ' <Niccolò> ', text: 'ciao' }).post.nick, 'Niccolò');
assert.equal(post({ text: 'hi', ref: '<bad ref>' }).ref, undefined);

// rejected
assert.equal(post({ text: 'x'.repeat(MAX_TEXT + 1) }).error, 'invalid');
assert.equal(post({ text: '   ' }).error, 'empty');
assert.equal(post({ doodle: [{ t: 'e', s: 4, c: 'i', p: encodePoints([[5, 50]]) }] }).error, 'empty');   // only the eraser: nothing drawn
assert.equal(post({ doodle: [{ t: 'p', s: 2, c: 'i', p: encodePoints([[5, 5]]) }] }).error, 'empty');    // only above the first line
assert.equal(post({ doodle: [{ t: 'e', s: 4, c: 'r', p: line.p }] }).error, 'invalid');                  // no rainbow eraser
assert.equal(post({ doodle: [{ ...line, s: 3 }] }).error, 'invalid');                                    // no such nib
assert.equal(post({ doodle: [{ ...line, p: 'AB' }] }).error, 'invalid');                                 // not three characters a point
assert.equal(post({ doodle: [{ ...line, p: 'AB!' }] }).error, 'invalid');                                // not base64
assert.equal(post({ doodle: [{ ...line, p: encodePoints([[128, 0]]) }] }).error, 'invalid');            // off the sheet
assert.equal(post({ doodle: [{ ...line, p: encodePoints(Array(MAX_POINTS + 1).fill([64, 64])) }] }).error, 'invalid');
assert.equal(post({ doodle: 'AAAA' }).error, 'invalid');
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
