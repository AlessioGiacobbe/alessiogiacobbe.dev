# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
yarn dev        # Vite dev server (renders client-side, no prerender)
yarn build      # Production build into dist/: both locales prerendered
yarn preview    # Build, then run the Worker and dist/ locally in the Workers runtime (wrangler dev)
yarn lint       # Run ESLint (also runs automatically on pre-commit via Husky)
```

There is no test suite — only linting.

Hosted on Cloudflare Workers (`wrangler.jsonc`): the static `dist/` as Workers Static Assets, with `worker/index.js` in front of every
request (apex → www 308, `/` → `/it` 307 for browsers preferring Italian unless the `lang` cookie says otherwise, immutable caching for `/assets/*`).
`/api/chat` goes to the visitors' chat: a Durable Object (`ChatRoom`, binding `CHAT_ROOM`, from `chat/src/chat.js`) holding one room's
WebSockets and history (SQLite storage). Wire format, limits and moderation (a word list in `chat/src/protocol.js`, then Llama Guard on
Workers AI, binding `AI`, real models and billed even under `wrangler dev`; doodles are looked at by Gemma 4 on Workers AI, and one it
refuses is seen by its sender only, with a review page for the admin; admin deletes with the `CHAT_ADMIN_TOKEN` secret, also from the
page's admin mode, `#admin=<token>`) are in `chat/README.md`. In `yarn dev` Vite proxies `/api/chat` to the chat's own Worker: `cd chat && npm run dev`.

## Architecture

Single-page Vite + Preact site (React APIs through `preact/compat`: `react` imports resolve to it) with bilingual support (EN/IT).
`index.html` loads `main.js`, which hydrates `<LangProvider><Home/></LangProvider>`; at build time its `prerender()` renders the page into
`dist/index.html` (en, served at `/`) and `dist/it/index.html` (it, served at `/it`), so the screens' content is in the HTML (SEO, no-WebGL fallback), with the locale's `meta_description` as the page's description.
Components are `.js` files with JSX (vite.config.js tells esbuild).

### Content is data-driven from one file

`/contents/home.js` exports a `sectionsItems` array — the single source of truth for all skills, projects, jobs, and certifications. To add or change displayed content, edit this file only.

### Component hierarchy

The page is a handheld in a fixed full-screen three.js scene: a real DS Lite model (`public/ds.glb`, see below), or a Game Boy (see "Game Boys"), floating in a room.
The room is an animated backdrop from `components/backdrop.js` (original 16-bit battle-screen style: two procedural layers, palette cycling, per-row sine warps on a coarse pixel grid),
drawn at ~240 rows into a small render target, scaled up with nearest filtering at the bottom of the device canvas, and kept quiet (each palette pulled
towards its average and partly to grey, so it doesn't compete with the console). A new pick morphs in: pattern fields, warps, sizes and palette are
interpolated (not cross-faded), and each layer's phases advance on the CPU at the blended speeds; `room` draws nothing and the CSS grid on `body` shows (also the fallback before WebGL).
Don't use EarthBound's (or any game's) actual backgrounds: they're ROM art. Shadows are a blurred texture on a plane behind each console and card.
The plastic gets its look from reflections: `studio()` in Handheld.js paints a small equirect panorama (sky gradient, three soft lights) used as the environment map.
To read as a photographed object rather than a render: a warm `lamp` (point light, so its light falls off across the console), a cool `rim`
from behind, a hemisphere light; ambient occlusion baked into the model (a 512x512 map, lid open in R and shut in G, mixed by the lid's
angle in `occlude`, multiplying the final colour: about half the frame time of the screen-space pass it replaced); a sheen on the shell;
a grain bump on the cards' plastic; film grain and a vignette over the whole page (`body::after`, `html::after`).
Normals are rebuilt after `mergeVertices` (area-weighted): the exported ones leave diagonal shading seams on the shell. The occlusion's UVs
are left out of that merge (their seams would split the normals) and the normals are copied back onto the model's own vertices.
The hinge's knuckles and the lid's shell then get crease-aware normals (`crease`: area-weighted, only faces within 50° of a
corner's own; they're un-indexed for it), or the sharp edges bled dark wedges along them on light shells. The lid's barrel
(the hinge's middle) samples a white texel instead of the occlusion map: its strips there overlap another part's, and one
band is a column a texel wide (grey patches and a wedge on a light shell).
On load it spins in shut, then the lid opens on its hinge; the hinge, the power switch, the on-screen power button or (when shut) a click anywhere toggle it.
It floats (bob, sway) and is "clicky": any press, on the model or relayed from the page, knocks it back at that point on a bouncy spring (`bump()`, `kick`), but not a held key's repeats (`held` in `ds-press`).
The top screen shows the head and the dialogue box; the bottom screen is the "game": a menu that opens one view at a time. B (or Esc) goes back.

```
pages/index.js           — `view` (menu / projects / work / chat / stack / themes / contacts), `open`, `theme`, `shell`, `backdrop`, `card`; keyboard
  ├── Handheld           — loads the model, renders the head; adopts the two <Screen> elements (CSS3DRenderer)
  ├── <Screen> top       — status bar (name, clock, Battery from navigator.getBattery), SpeechBubble: typewriter lines from `talk.<topic>`;
  │                        in the chat view, the chat's history instead (ChatSection portals it into `chatTop`), the head
  │                        small in a strip on its left (`chatting`)
  └── <Screen> bottom    — menu panels, or a view inside ScrollPane; button bar (back, locale, themes, CV in the page's language: `cvOf`, power)
        ├── ScrollPane   — the view's scroll area with its own bar (arrows, draggable thumb); the native bar is hidden
        ├── ProjectsSection / WorkSection / StackSection / ThemesSection / contacts
        ├── ChatSection  — the chat (lazy-loaded): a ruled sheet (128x96 pixels at 2x, text on its first line), tools on the
        │                  left, send / copy / clear on the right; replaces ScrollPane and the title bar
        └── TopicIcon    — icon registry (react-icons)
```

Buttons on the page and on the model are one set: the page dispatches `ds-press` (`detail: {name, dir}`) to animate a model button,
clicks on the model's buttons call `onButton(name, dir)`. Keys: arrows = dpad (moves between panels), Enter = A, Esc = B; on the model X = menu, Y = themes.
The DS model has no Start or Select: Handheld removes the two buttons and cuts their labels out of the base's printing on load.
The pointer near the power switch (the base's right side) turns the console's side out (`reach`), so the switch can be slid.
The switch's geometry is rebuilt on load after a real DS Lite's (a flat slider in the shell's plastic, nearly flush, with a small arrow); a toggle
slides it towards the hinge, within the base's slot, eased both ways, and the page switches the console 160 ms later (`toggle`), once it's there.

### Work as game cards

Each job in `where_i_have_worked` is a game card floating beside the console in the work view only (two columns; on narrow screens a hand of cards
along the bottom edge, overlapping, each further in front than a card is thick and hardly swinging, so they don't go through each other; dealt in one after another, each from the corner nearest it; other views send them back out there), always turned to the camera. The card is built in Handheld after a real one (33 x 35 mm, from photos of one): `cardShape` (bottom left corner clipped, a notch in the right
side), the sticker in a recess with a raised rim and an arrow under it; on the back raised lettering and a printed code (`cardBack`: the site's own words, no console
maker's marks) and 17 gold contacts between ribs. Its sticker is drawn on a canvas by `cardFace()` from `cardLabel()` in WorkSection.js, laid out like a
real one: a white band with the console's name (typed, not the logo), the art (the `logo`, the company's own, under public/logos/, taken from its site, on `logoBg`; or the name
without one), a round badge with the years in the job's `color` ("present" / "oggi" for the current job; redrawn when the language changes), the role and the name in a pill, the card's code in a white band below. In the work list and the job's banner each company shows its square site `icon` (on `iconBg`), like a game's icon on the system menu. Drag one over the console and let go (or tap it in the work list): the page's `card` changes, and Handheld
shuts the lid, tips the console's back edge towards the card, pops the old card out (it rises over the slot and in front of the console before it floats home, so it doesn't go through the console; the new one sets off once it's nearly there), slides the new one into Slot-1 (`SLOT`, the mouth of a recess in the base's back edge), sits up, opens.
The card stops with its end just out of the slot (`SEATED`) and stays drawn there (at the device's size, in the carousel too), so it's seen to stop.
On its way to the slot a card turns over on its long side (label down, contacts first, as in a real DS Lite), and back when it comes out.
The work view then shows that job; `Eject` empties the slot. Each console colour has its own card in it (the page's `slots`, by
colour, for the session): picking another colour, its own card is already in (`wear` swaps it with no animation, the consoles only
trade places while shut), and the consoles in the row and at the edges show theirs in their slots (copies of the job's card). Cards and their shadows are drawn on the device canvas (`cardScene`, after the
consoles) and move to the top canvas (`penScene`), above the DOM screens, only while over a screen that shows; that canvas
also draws the device as depth only (`ghost`), so a card can go behind it or into the slot. A pointerdown on a card is taken in the capture phase (and its click swallowed).

### Themes and consoles

`ThemesSection.js` holds the palettes, saved in localStorage (`ds-theme`, `ds-shell`, `ds-backdrop`). The third row picks the backdrop (`BACKDROPS` in backdrop.js).
- Menu colour: 16 `THEMES`; `paint()` sets `--ds-accent` (the colour) and `--ds-ink` (darkened until it reads on white and carries white text). Use these, not fixed blues.
- Name in the chat (`NameField`, first row): a new visitor gets a random one (`randomNick` in chat/src/protocol.js, "Curious Otter" /
  "Lontra Gentile"), saved as `ds-chat-nick`; edited only here, checked with `cleanNick` and the word list (`rude`). protocol.js is
  imported dynamically by the page, so it stays out of the first load. The sender's country comes from Cloudflare (`cf.country`, set by
  `handleChat`), never from the page; messages show it as a flag.
- Console colour: `SHELLS` (`body`, `button`, `text`). Handheld clones the model once per shell into a ring of shut consoles (`offset` is an
  unbounded slot, `around`/`nearest` take the short way round: the last colour sits next to the first). While `browsing` ("Browse consoles"
  in the themes view) the lid shuts, the row shrinks (`SMALL`) and spreads in (`BROWSE`) as a carousel with each name under its console (DOM
  tags placed by the tick). Drag, swipe, wheel or d-pad move it (`onCentre`); a tap (or Enter) picks: that one zooms in and opens, the
  others shrink away. Esc cancels.
  Outside the carousel (open, menu views, not the work view) the next colours either side wait shut at the view's edges, cut off by them
  (`peek`, `PEEK` of the device's size, at most half showing; none without room, as on phones), no names. Pointed at, one grows a little and
  comes in; a tap opens the carousel (`onBrowse`), which moves one step to it once the lid is shut.
  The springs are `spring(x, v, goal, k, c)` in the tick: tune `k` (stiffness) and `c` (damping) there.

Screens are laid out at 320x240 CSS px (sizes in `styles/globals.css` and the components are "screen pixels").
Handheld sizes the outer div to the screen's on-screen pixels and sets `zoom` on the inner one, so text rasterises 1:1.
The screens are drawn by CSS3DRenderer in their own scene, `CSS_SCALE` (1000) times bigger than the model's world (copied each
frame from markers on the model, with the camera as far again): it takes world units for CSS pixels, and in the model's few
units Chrome, at the edge of its precision, left the bottom screen out of some frames with the console turned.
Each <Screen>'s wrapper div is its "home" and must stay its only child (Handheld moves the node out and back).
Layers, bottom to top: device canvas (WebGL: backdrop, consoles, cards), screens (DOM), top canvas (WebGL: depth-only device, a card over a screen).
The top canvas is drawn only while a card is on it (`inked`); otherwise it's cleared once and left.
Nothing is first drawn in the frame it's first seen in: before the first tick, while the chip still says "Powering on", every scene's
shaders are compiled on both canvases (`compileAsync`, each scene with its own lights and render target; what the top canvas draws,
cards, cable and stickers, is lent to its scene for it) and each canvas draws one frame of everything, shown or not, into a scissored
pixel (buffers, textures and the GPU's pipelines are made at a thing's first draw). So a transition should make no program, texture,
buffer or vertex array: anything new that comes in later (a label redrawn, a game's cartridge, a photo, the camera's model) gets
`initTexture` / `compileAsync` on both renderers when it's made. The cards' labels are redrawn one a frame (`relabel`: the language,
or the other Game Boy). `checkShaderErrors` is on in `yarn dev` only (it reads each shader's log back at its first use).
Rays at a console by the hundred (placing the stickers at load, laying one down, turning it) go through `components/terrain.js`:
its triangles sorted once into a grid across the rays' direction, then microseconds a ray (a Raycaster tries all 15 thousand
triangles for each, a millisecond); `node scripts/check_terrain.mjs` checks it against one.
Quality adapts (`govern` in the tick): under 50 fps it steps down the pixel ratio; it steps back up with room to spare,
and undoes a step that didn't help (a capped rate). Not in the first 3 s (`GRACE`): the entrance says nothing of the GPU.
Load, kept low (it runs all the time): both scenes draw about 60 frames a second at most (a tick sooner than 10 ms after the
last returns: on a 120 Hz screen every other refresh), and 30 at rest (`still`: no pointer, wheel or key for 3 s, no prop
change, nothing on its way: entrance, card swap, drag, talking head, the move to /fireworks; the adaptive quality doesn't
count those frames); a canvas is drawn at no more than about 6 million device pixels
(`sharpest()`, Fireworks' `PIXELS`); layers with nothing to show are hidden (the top canvas when nothing's on it, the
fireworks' front canvas and night outside use, the whole console while the fireworks cover it), and the room's CSS grid is
hidden under an opaque room (`covered` on <html>). No blend modes over the page (the grain is dark and light specks laid on
plainly): one has the browser copy the whole page under it every frame.
The DOM can't be occluded by WebGL, so the screens fade out (and go `inert`) before the lid moves.
Until the scene draws its first frame (`onReady`), the page shows a "Powering on" chip (`loading`).
Without WebGL (`onFail`) the two screens stay in the page, stacked flat.
Framing: the open device fits the height and its screen the width, and a narrow view still shows all of its width (phones).
iOS Safari (`edge`: index.html's inline script sets the class and `--edge-h` before the first paint) draws a page under its bars only if
it's scrolled and nothing in it reaches above its top (the grid and the grain overhang: the body clips them there) or, from the first paint,
is fixed against its top or bottom edge. So there the scene's layers (`.scene`) are absolute, `LIFT` (120px) taller than the screen, the page
is held scrolled by `LIFT` (overflow hidden: the user can't scroll it), and the camera, which sees the whole canvas, is moved so the device sits in the window's middle (not `setViewOffset`: CSS3DRenderer stretches the screens by a view offset that isn't uniform).

### The model

`public/ds.glb` (preloaded by `index.html`, fetched alongside three.js) is exported from a purchased DS Lite model (`project_main.blend`, not in the repo) by `scripts/export_ds.py`
(run it with Blender: command in its docstring; it also bakes the occlusion map with Cycles, about a minute on the GPU). Node names are the contract with Handheld.js: `base`, `lid` (origin on the hinge,
rotation.x 0 = shut, `OPEN` = open), `hinge`, `power`, `dpad`, `btn_a|b|x|y|start|select` (start and select removed at load), `screen_bottom`, `screen_top`.
Materials are rebuilt in Handheld.js by their Blender names (`Material`, `back`, `button`, `button_text`, `screen`, `lights`).
Leave the model's own markings (labels, lid emblem) as they are.

### Game Boys

The carousel has two rows (`ROWS` in pages/index.js, Handheld's `kinds`): the Game Boy on top, the DS below (↑/↓ in the carousel,
or a vertical swipe; each row stays where it was left) (past the last row, the rows lean that way and back). The Game Boy's colours are `GB_SHELLS` in ThemesSection.js: the original's
grey (`model: 'dmg'`) and the Color's (`gbc`), each colour naming its model. The page's `row` and `shells` (a colour per row; localStorage
`ds-kind`, `ds-shell`, `gb-shell`) give `kind` ('ds' | 'dmg' | 'gbc'); `?dmg` / `?gbc` force one in `yarn dev`. `slots` stay keyed by
colour name (the names don't repeat across rows).
Handheld builds one set of parts per model (`PARTS`: device, ghost, markers, slot, materials; `MODELS` has each one's UI size, buttons,
switch, sticker, seating) and the rows' consoles from them (`ROWS`, `twins`, spaced by `pitch`: the row's widest, a Game Boy's and a
third, and long enough that, browsing, the ring's ends stay out of the view: 7 Game Boys fit in a wide one); the one in front (`A`) changes
in `wear`, while shut. A model that doesn't load drops its row; the DS is required.
A Game Boy has no lid: its switch stays where it's slid (exported ON; the DMG's on the top edge, where `reach` tips the top towards you;
the Color's on the right side, as on the DS); it clicks as it gets to either end, and the lid's clock runs down at once (6/s). One DOM screen, `bottom` (160x144, `GameBoyScreen.js`, lazy: a system menu with its
own cursor, reached through `gbKeys`; Start = home, Select = options; its boot plays once the screen shows (Handheld's `onLit`, the page's `lit`); LCD palettes as `--gb-0..3`; its presses blip, `blip.js`: short pulse-wave notes of our own, not the console's, none on a held key's repeats); `top` is left empty and hidden.
The volume wheel (node `volume`: the DMG's on its right side, the Color's on its left, cut off inside the shell, so Handheld moves
its origin onto the axle and turns it only a little, `volTurn`): pointed at, that side turns out (`vreach`); the wheel or a drag up
and down there sets the page's `volume` (`onVolume`, for the visit), which the game's sound and the blips follow; a label beside it a moment.
Its home is a hero (the entry's icon on a plate, name, help line) over a dock; projects a page each, work a shelf of carts; pixel
bits in `Bits.js`, styles in the `.gb*` block. No chat on a Game Boy (5 entries; a `chat` view falls back to the menu).
Jobs are cartridges (dmg.glb's `cart`, in the job's own `cart` plastic from home.js: muted colours real carts came in; `MODELS.dmg.cart`
without one; `cardFace` with the console's `brand`), seated a little below the slot's mouth, label out the back.
Games: a file dragged over the page draws a Game Boy (the page's `lure`, a ref to the pointer: the front one leans and drifts to it on
springs, `pull` in the tick, coming forward as it nears the screen; the LCD says where to let go, `gb.drop.*`), with a beam from
behind its screen to the pointer (`drawBeam`: a 2D canvas between the device canvas and the screens; a soft cone in `--ds-accent`,
a white core, rings running into the console). Let go on its screen (or within a third of its width round it), a .gb or .gbc of at
most 8 MB whose header checksum is right becomes a cartridge (the page's `cart`): its label is `gameFace`, the box's art for a known game
(`components/cover.js`: the ROM's SHA-1 looked up in No-Intro's list from libretro-database, then libretro-thumbnails' `Named_Boxarts`,
both fetched by the browser from raw.githubusercontent.com, CORS open, at most 3 s; never stored or served by the site; `trim` cuts off the box's
left band, then the picture's top 88% is drawn full height, the sides filled with its edges' colours), or else the
game's busiest frame in its first eight seconds (`peek` in gb.js, a silent instance of its own: a ROM has no icon), and the header's title, on the Color's
black plastic for a Color game; it comes up (from 30% of its size) where it was let go and sets off at once,
over the slot, or beside the console while the last one comes out, then goes in as a card does (two such carts in the deck, `c.game`,
indices `GAME` and `GAME + 1` in `slots`, taking turns so a new one goes in as the last comes out; out of the work view's layout, not
grabbable, ejected off the top of the view; one console holds it at a time). It plays in place of the menu (the page's `rom`: while
it's the front console's card and seated, `onSeated` from Handheld; a canvas in `GameBoyScreen`, no pixel gaps over it, `.gb-play`;
on the original in the LCD's shades through `gb-ink`), from the start each time it's seated or switched on; any other file gets a
word on the screen and the console shakes its head (`ds-press` `shake`), a drop elsewhere springs back. The emulator is binjgb (MIT), vendored in `components/emu/` with its LICENSE (binjgb.js
with an `export default` added, binjgb.wasm, and `gb.js`, its wrapper), imported only once a game is dropped; no ROM or boot ROM in the
repo. A cartridge's saves (its battery-backed RAM) stay in the browser: localStorage `gb-save:<global checksum>:<title>`,
read back as it starts, written a second after the game changes them (at most once a second) and as it pauses or stops. Keys: arrows, X = A, Z = B, Enter = Start, Shift or Backspace = Select (down and up; the page's own keys leave them alone
meanwhile); the model's buttons too (`game`, held until the pointer lets go). Sound on (a browser holds it until the page has had a
gesture, and a drop isn't one: the first click, tap or key anywhere starts it), a Sound and an Eject game chip on the page (muted
stays for the visit). Paused while the tab is hidden, browsing or at /fireworks; switched off, ejected, a cart put in, or another
console or colour picked, it stops and is freed (`stop()`); never started on a canvas that's gone. On the DS none of this: a dropped file is the browser's.
Link cable (`components/cable.js`: rope, plugs, the transfer's clock; `LinkScreen.js`: its LCD; Handheld's block after the stickers
feeds it each frame): with a Game Boy open in front (not in the work view), the pointer beside it on its port's side (`linkNear`: from its edge
out, left only well over the console; a tap there, on a touch screen) turns that side out and drops a cable in from above; both go back as it leaves. A plug is `sky`, `free`, in `hand` or in a `port` (`PORTS`: where each
model's is, measured on the models: the DMG's on its right side, the Color's on its left). `a` goes into the front console (which
turns that side out, `linkTurn`), then `b` comes down for a neighbour, the guest: the one on the plug's side comes in (`come`,
`welcome`; without room, as on phones, over the front one's bottom corner). Both in, a make-believe transfer (a loading screen's
nonsense, `gb.link.send`): the page's `link` (`onLink`: wait, hello, send, done, cut) puts LinkScreen over the menu or a game (held meanwhile),
the guest's LCD is a small canvas. B, or a plug pulled out, stops it; another console, browsing, off, a card or /fireworks lets it
all go (`release`). Drawn on the cards' canvas, or the top one while over the lit screen; at rest it doesn't keep the scene at 60.
Camera (`GameBoyCamera.js`, lazy; the home's `camera` entry, Game Boys only): its cartridge (index `CAMERA`, after the games'; the page's
`shooting` once it's seated and its view is open; in one console at a time) floats on the right in that view, to drag in or put in with A.
It's the real one's shell: `public/camera.glb`, fetched when the view first opens (`fetchCamera`; until then an A waits for it), from
hatchman's GPL-3.0 remodel by `scripts/export_camera.py`, dressed in `cameraCart.js` (the blue one, its sticker typed); its licence goes with it
(`public/camera.LICENSE.txt`). Keep it like the real one: no made-up details. It goes in facing you (no turning over: the lens and the sticker
show over the slot), its ball (`eye`) turns after the pointer, and the view draws back and up so it's all in (`tall`, `TALL`, `raise`).
Seated and its screen lit, it asks for the camera by itself (again when the tab's back; a refusal has a retry), then a mirrored 128x112 viewfinder in four shades (`develop` in
`gbPhoto.js`: exposure, edges, a 4x4 Bayer dither; checked by `node scripts/check_gb_photo.mjs`), 15 a second. The tracks stop (`stop`) whenever
it can't be seen: B, eject, off, another cartridge or console, browsing, /fireworks, tab hidden; a grant that comes later is let go at once.
A takes a photo (not mirrored) and it's printed (`Print`, one for each of the page's `photos`: out of a printer's mouth, an instant photo in dots, the date
under it), then hung in the scene, on the wall behind the consoles (`wall.js`, its own scene, drawn before theirs; the page's `wall`): by the console in front,
so it goes with it (smaller in the carousel, away when another's picked); dragged it's on the top canvas, let go it goes on the way it was thrown and is pinned clear of the console (no room for
that, on a phone: it stays in front). Its save
(PNG) and delete buttons are drawn on its bottom edge, shown when it's pointed at, tapped or focused (`Print` keeps real ones, for the keyboard; without WebGL it's all DOM). Frames never leave the browser; the photos are there for the visit, nothing is stored.
Stickers (Game Boys only at load): the head (the head mesh rendered once) on about a third of them (one at least), the speech bubble on one at least, up to two others each, from `designs` in Handheld
(TopicIcon's icons, which it exports: the logos on clear vinyl cut round them, plus a few printed ones), the printed ones die-cut with a white border; glossy and a little
domed; one in five, any of them, holographic (`holo`, its own material per design, `foil()`: a diffraction rainbow in bands, added as
light of its own, sliding with the normal and the view, so it shifts as the console floats, turns to the pointer or a flap curls, with
glitter; on a clear one's logo, a printed one's ground under its ink, or faintly all over the head's photo, a laminate).
Placed at random over the front (rays down onto `P.pristine`: flat under the whole shape, off the buttons, middle not on the screen, apart).
They peel: pull a point of one and the flap curls back from there (`bend`: fold line, a cylinder of `CURL`, then straight, white
backing showing), past its far edge it comes off into the hand (top canvas, facing you, droops), let go over any console's face
(the DS too, its lid in the carousel; all over a screen, at the height of the face round it) it lays down from its top edge, on top
of the others there, at the tilt it had (`tilt`, from the console's up; turned with the wheel, held or pointed at on a console, or
a second finger, `twist`; square near a quarter turn, `detent`; a hint under it the first time), square on the console's face (the hit's normal put on the console's nearest axis: a button's rounded top or a
groove's side would tilt it), draped over a button or into a recess or holes (`relief`: heights felt on a grid there, each point no
lower than any other less a slope, as a stiff sheet goes); off the console's edge it goes back. A front console's sticker moves to the top canvas while over a lit screen.
The speech bubble's words (`edit`): tapped twice it comes off to the middle of the view, big, the rest blurred (`veil`), and what's
typed is drawn on it as it's typed, three times as sharp (a field no one sees has the keys; a steady caret and the selection drawn too; once it's up, what's under the veil keeps its last frame and only the top canvas draws), the bubble growing
wider for longer words (`ax`, its width in heights, up to `WIDEST`), then the words wrap there (Shift+Enter starts a line; a
textarea, 60 characters), the bubble growing taller (`tall`), and shrink to fit both ways; Enter or a tap anywhere lays it back
where it was, Esc with the old words. That sticker only (its own materials), for the visit.
`public/dmg.glb` and `public/gbc.glb` come from CC BY 4.0 Sketchfab models (not in the repo; credit still to add) through
`scripts/export_gb.py` (commands in its docstring): nodes `base`, `screen` (a 10:9 quad over the LCD), `power`, `dpad`, `btn_a|b|start|select`,
`volume`, `contrast`, the empties `slot` and `sticker`, and `cart`; materials as Handheld rebuilds them (`Material`, `bezel`, `button`,
`dpad`, `rubber`, `print`, `screen`, `lights`, `metal`; `switch`, `dark`, `print_red` keep their colours). The DMG's shell and cartridge
get `crease` normals. A Game Boy's occlusion map has the same factor in R, G and B (no lid).

### /fireworks

An endless, tilted grid of firework packs (`components/Fireworks.js`, lazy, its own WebGL canvases) over the console, on a cream
table (`.fireworks` in globals.css). Opened by ten taps on the head or its dialogue box (some taps get a line in the dialogue box: `taps.<n>` in the
locales), or the cheat code ↑↑↓↓←→←→ B A on the keyboard or the model's buttons (a "fireworks" button in `yarn dev`); `/fireworks` and
`/it/fireworks` are prerendered with the table already covering the page, and the worker sends Italian browsers to the second.
Packs are full size in the window's middle, squeezed smaller towards its edges and faded out there (`CORE`, `SOFT`, `FAR`), so
cells come and go seamlessly; only cells that can show exist (a pool). Getting there is one move for both scenes (`glide.js`, a
shared progress read every frame): Handheld's camera goes down (`strip`: the consoles, screens and tags go up out of the window)
and its backdrop turns into the table's cream (the blit's `cream`), while the packs come up from below as far (`RISE`, the
bottom rows a little later); then the layer's own cream takes over, unseen. Back, the other way, quicker. Reduced motion: a
fade. Loaded at /fireworks, the packs rise in the same way over the page's cream. `onShown` pauses Handheld's tick while it's
all there. It's mounted hidden from the fifth tap (or ↑↑↓↓) and warmed up
before it moves (labels uploaded, shaders compiled), so the move starts at once and doesn't stall; clicks pass through the
layer until it's all there. Labels: `covers/*.png` (cut out of photos)
→ `public/covers/*.webp` by `node scripts/covers.mjs`.
A tap on a pack picks it up (a second canvas in front; the table's canvas gets a blur, eased in the tick) with a button to add it
to the row bottom right: three packs fanned like a hand of cards (the same one more than once too; a fourth pushes the first out;
a tap on the row takes the last off). No names on screen; its type is Nunito at 900, not the pixel font. With three, "Light them"
sits over the row's foot (the packs behind it): lit, the three fly off (the row is empty again) and the show starts; a tap in the
sky sends a quick shell up from under it, bursting there (`shoot`). A `multiply` div between the canvases is the night, its colour
the light the bursts throw (`sky.light`). `components/pyro.js` has each pack's DNA (pattern, colours measured from its label,
trail, ending) and the sky: additive points with trails, one dense show of the three together (all from the ground: shells,
fans, mines; a finale, three shells carrying all three, a gold curtain; it ends while the gold still hangs: what's left goes out
and the light comes back), its star counts scaled down when frames run slow (`q`).
Performance: each canvas is capped at `PIXELS`; only one canvas draws at a time when it can (the row lies on the table's canvas
until it's blurred or night; the table stops drawing once fully blurred); the sky draws nothing (draw range 0) when empty.

### The 3D head

`public/head.json` + `public/head.png` are generated from `public/avatar.jpg` by `scripts/make_head.py`
(MediaPipe face landmarks + hair/face segmentation → Delaunay mesh, texture crunched to 128px / 15-bit).
Handheld renders it into a 256x192 nearest-filtered render target shown on the top screen.
To use a new photo, rerun the script (setup steps in its docstring). `three` is dynamically imported so it stays out of the first load.

### Design system

Inside the screens, a handheld system-menu look (an original rendition: own icons from react-icons, no console assets):
striped grid with dotted crossings (`.ds-grid`), status bar of chips (`.ds-status`, `.ds-chip`), title bar (`.ds-title`, folded
away with `.is-off` in the menu and the chat),
small system icons along the bottom (`.ds-icons` + `.ds-btn`), bevelled panels (`.ds-panel`: long `.ds-slot`, square-ish `.ds-app`)
whose cursor is a blue frame with breathing corner brackets, plain cards (`.ds-card`), glass over each screen (`.ds::after`).
Tokens are CSS variables in `styles/globals.css` (`--color-*`, `--ds-*`). Fonts: Nunito for text, Pixelify Sans (`.pixel`) for system labels.
Both are self-hosted, latin subset only: woff2 files in `styles/fonts/`, `@font-face` and `--font-body` / `--font-pixel` in `styles/fonts.css`
(Handheld reads `--font-body` to draw the cards' labels), preloaded by `index.html`. Avoid CJK fonts (hundreds of kB).
Tailwind is 3.3: no `h-dvh` utilities, use `h-[100dvh]`; opacity modifiers only in steps of the default scale (e.g. `/80`, not `/85`).

### Key patterns

- **No API/database** — all data is static JS objects; the one server part is the chat (`chat/`).
- **Styling**: Tailwind utilities plus the few component classes above. No CSS modules.
- **Motion**: the device (spin-in, lid, button presses), the head (drop-in on every boot, idle sway, watching the pointer), the dialogue box (keyed on topic and locale: it pops and retypes when either changes), CSS entrances that replay when a view opens (`.settle`; the page's chips leave the same way back with `.leave`). All respect `prefers-reduced-motion`.
- **State**: Local `useState` only — no Redux or Zustand; the one Context is the language (`i18n.js`).
- **Hydration**: the first client render must match the prerendered HTML (Preact silently keeps the server's attributes on a mismatch, it only fixes text):
  anything time-based (years of experience) must render the same on server and client — round to months, not milliseconds; client-only values (clock, battery, localStorage) go in effects.
- **i18n**: `useTranslation('index')` from `i18n.js` → `{ t, lang, switchTo }`; `t(key, vars, { returnObjects })` as next-translate had it (dotted keys, `{{var}}`, arrays with `returnObjects`, a missing key comes back as is).
  Both locales' strings are in the bundle: the switch (`switchTo`) swaps them in place, pushes `/` or `/it`, sets `<html lang>` and the `lang` cookie; the 3D scene and the view stay.
  Translation keys live in `/locales/en/index.json` and `/locales/it/index.json`.

### Adding a new icon

Import it from `react-icons` in `components/TopicIcon.js` and add an entry to the `icons` map.
