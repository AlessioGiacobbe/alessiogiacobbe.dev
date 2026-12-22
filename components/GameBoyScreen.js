import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import useTranslation from '../i18n';
import { sectionsItems } from '../contents/home';
import { JOBS } from './WorkSection';
import { LINK_LABELS } from './ProjectsSection';
import { STACK } from './StackSection';
import ScrollPane from './ScrollPane';
import { BACKDROPS } from './backdrop';
import Bits, { GLYPHS } from './Bits';
import { blip } from './blip';
import LinkScreen from './LinkScreen';

// The Game Boy's screen: the site the DS shows on two screens, on one LCD, as the system menu a 1989 handheld might
// have had (an original take: no console maker's marks, art or screens). Laid out in LCD pixels, GB_UI (Handheld zooms
// it, as it does the DS's 320x240), in the pixel font at its own size, drawn from the palette (.gb-lcd in globals.css).
// `variant`: 'dmg', the original (four shades of a green LCD, or another LCD's), or 'gbc', the Color (colour palettes).
// The page keeps the view (the DS's: menu, projects, work, chat, stack, contacts, themes, here "options") and hands the
// console's buttons to `keys`. Only ever rendered in the browser (the prerender is the DS), so it can read localStorage
// and the clock as it renders.
export const GB_UI = { w: 160, h: 144 };

const GameBoyCamera = lazy(() => import('./GameBoyCamera'));   // the camera's viewfinder, when its cartridge is in

// the LCD's colours, darkest first. The original's are its four shades (its accent and its light are the two middle
// ones); the Color's add an accent and its light, for the icons and the cursor
export const PALETTES = {
    dmg: {
        green: ['#0c1c12', '#3a603a', '#85a564', '#c5dc8d'],   // a lit DMG's (after measured ones): muted, not the emulators' acid green
        grey: ['#1f201d', '#53564e', '#8f9389', '#c9cbbf'],     // the later grey LCDs
        night: ['#0a2a2e', '#1c5e61', '#3ea59b', '#92dfca'],    // a teal backlight
        amber: ['#2b1606', '#6c3b0e', '#c7791f', '#f3c46c'],
    },
    gbc: {
        teal: ['#0f2a2e', '#2d6e6a', '#a6dbd0', '#f2fbf8', '#ff5a5f', '#ffd3a8'],
        berry: ['#2d0f1c', '#8a2c52', '#f3b5c7', '#fff4f6', '#2a9df4', '#bfe6ff'],
        grape: ['#1c1235', '#563b9a', '#c8bbef', '#f6f3ff', '#e9a800', '#ffe9a3'],
        kiwi: ['#132a10', '#3f7d2c', '#bfe39a', '#f6fcec', '#e8562a', '#ffd166'],
    },
};
const STORE = { dmg: 'gb-palette', gbc: 'gbc-palette' };
const saved = variant => {
    try { const name = localStorage.getItem(STORE[variant]); if (PALETTES[variant][name]) return name; } catch {}
    return Object.keys(PALETTES[variant])[0];
};
const vars = ([c0, c1, c2, c3, hi = c1, lo = c2]) => ({ '--gb-0': c0, '--gb-1': c1, '--gb-2': c2, '--gb-3': c3, '--gb-hi': hi, '--gb-lo': lo });

// the home's icons, 16x16 (Bits: '0' outline, '1' accent, '2' its light, '3' lightest)
const ICONS = {
    projects: [
        '................', '................', '.0000...........', '.02220000000000.',
        '.02333333333320.', '.02333333333320.', '.00000000000000.', '.01222222222210.',
        '.01111111111110.', '.01111111111110.', '.01111111111110.', '.01111111111110.',
        '.01111111111110.', '.00000000000000.', '................', '................',
    ],
    work: [   // a cartridge: the jobs are cartridges here
        '................', '..0000000000....', '..02222222220...', '..022222222220..',
        '..020000000020..', '..020333333020..', '..020311113020..', '..020333333020..',
        '..020311133020..', '..020333333020..', '..020000000020..', '..022222222220..',
        '..022212122220..', '..022222222220..', '..000000000000..', '................',
    ],
    stack: [
        '................', '................', '....00000000....', '....03222220....',
        '....02222220....', '....02222220....', '....02222220....', '.00000000000000.',
        '.03111110311110.', '.01111110111110.', '.01111110111110.', '.01111110111110.',
        '.01111110111110.', '.00000000000000.', '................', '................',
    ],
    contacts: [
        '................', '................', '................', '.00000000000000.',
        '.00333333333300.', '.03033333333030.', '.03303333330330.', '.03330333303330.',
        '.03333000033330.', '.03333333333330.', '.03333333311330.', '.03333333311330.',
        '.00000000000000.', '................', '................', '................',
    ],
    themes: [   // a gear: the options
        '................', '......0000......', '..00..0220..00..', '..020022220020..',
        '...0222222220...', '...0222002220...', '.002220..022200.', '.02220....02220.',
        '.02220....02220.', '.002220..022200.', '...0222002220...', '...0222222220...',
        '..020022220020..', '..00..0220..00..', '......0000......', '................',
    ],
    camera: [   // the camera's cartridge: its ball, its sticker
        '................', '.....000000.....', '....00333300....', '...0033333300...',
        '...0033003300...', '...0033003300...', '...0033333300...', '....00333300....',
        '..000000000000..', '..002222222200..', '..021111111120..', '..022222222220..',
        '..022222222220..', '..022222222220..', '..000000000000..', '................',
    ],
};
// a cartridge on the shelf, 28x32: the corner cut, grip ridges, a label (the company's icon goes on it), an arrow
const CART = Array.from({ length: 32 }, (_, y) => Array.from({ length: 28 }, (_, x) => {
    const cut = x - y - 24, label = x >= 3 && x <= 24 && y >= 7 && y <= 27;
    if (cut > 0) return '.';
    if (cut === 0 || x === 0 || x === 27 || y === 0 || y === 31) return '0';
    if (label) return x === 3 || x === 24 || y === 7 || y === 27 ? '0' : '3';
    if ((y === 2 || y === 4) && x >= 3 && x <= 20) return '1';
    if ((y === 29 && x >= 12 && x <= 15) || (y === 30 && x >= 13 && x <= 14)) return '1';
    return '2';
}).join(''));

// the home: the entry under the cursor big, all of them in a dock below (no chat on a Game Boy: it's the DS's)
const ENTRIES = ['projects', 'work', 'stack', 'camera', 'contacts', 'themes'];
const PROJECTS = sectionsItems.find(s => s.name === 'things_i_did').items;
const COUNTS = { projects: PROJECTS.length, work: JOBS.length, stack: STACK.length };
// what A does in each view, in the bottom bar
const ACTS = { projects: 'open', work: 'insert', camera: 'insert', contacts: 'open', themes: 'change' };
const period = (job, present) => `${job.since.slice(-4)} - ${job.end ? job.end.slice(-4) : present}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// the items the cursor can be on: the ones showing
const shown = root => [...root.querySelectorAll('.gb-item:not(:disabled)')].filter(el => el.offsetParent);
// the cursor onto an item (data-cur: it stays there when focus goes elsewhere, as a click on the model takes it)
const mark = (cur, el) => {
    if (cur.current === el) return;
    cur.current?.removeAttribute('data-cur');
    cur.current = el;
    el?.setAttribute('data-cur', '');
};
// the value `by` steps from `value` in `list`, round the end
const turn = (list, value, by) => list[(list.indexOf(value) + by + list.length) % list.length];
// a stepped slide in from the side the cursor went to
const slide = by => (by > 0 ? 'gb-from-r' : by < 0 ? 'gb-from-l' : '');

// pictures through the screen: on the original, their brightness in its four shades; on the Color, four levels a channel.
// One filter for the page (.gb-ink), static: the pictures it's on are small
function Ink({ variant, colors }) {
    const channel = i => colors.slice(0, 4).map(hex => (parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255).toFixed(3)).join(' ');
    const table = i => (variant === 'dmg' ? channel(i) : '0 0.333 0.667 1');
    return (
        <svg aria-hidden="true" width="0" height="0" className="absolute">
            <filter id="gb-ink" color-interpolation-filters="sRGB">
                {variant === 'dmg' && <feColorMatrix type="matrix" values="0.3 0.59 0.11 0 0 0.3 0.59 0.11 0 0 0.3 0.59 0.11 0 0 0 0 0 1 0" />}
                <feComponentTransfer>
                    <feFuncR type="discrete" tableValues={table(0)} />
                    <feFuncG type="discrete" tableValues={table(1)} />
                    <feFuncB type="discrete" tableValues={table(2)} />
                </feComponentTransfer>
            </filter>
        </svg>
    );
}

// a picture at the LCD's own resolution: drawn into a size x size canvas (contained, on `bg`), one canvas pixel to an LCD pixel
function Pixels({ src, bg = '#fff', size, className = '' }) {
    const ref = useRef(null);
    useEffect(() => {
        const img = new Image();
        img.onload = () => {
            const ctx = ref.current?.getContext('2d');
            if (!ctx) return;
            const k = Math.min(size / img.width, size / img.height), w = img.width * k, h = img.height * k;
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, size, size);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        };
        img.src = src;
    }, [src, bg, size]);
    return <canvas ref={ref} width={size} height={size} aria-hidden="true" className={`gb-ink shrink-0 [image-rendering:pixelated] ${className}`} style={{ width: size, height: size }} />;
}

// the A or B button, in the bottom bar
const Key = ({ k }) => <span aria-hidden="true" className="gb-key">{k}</span>;

// power on: the site's name comes down a pixel at a time and lands in the middle (the original), or drops in letter by
// letter in the palette's colours (the Color); a glint runs along it, the address shows. Any button, or a tap, skips it
const TINTS = ['--gb-hi', '--gb-1', '--gb-0'];
function Boot({ variant }) {
    return (
        <div aria-hidden="true" className="gb-boot">
            <p className="gb-word text-[22px] leading-[23px]">
                {[...'giacobbe'].map((c, i) => <span key={i} style={{ '--i': i, color: variant === 'gbc' ? `var(${TINTS[i % 3]})` : undefined }}>{c}</span>)}
            </p>
            <p className="gb-tag gb-dim">alessiogiacobbe.dev</p>
        </div>
    );
}

// status bar clock, 24-hour
function Clock() {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), 10000);
        return () => clearInterval(id);
    }, []);
    return <time className="ml-auto shrink-0">{`${now.getHours()}`.padStart(2, '0')}:{`${now.getMinutes()}`.padStart(2, '0')}</time>;
}

// a file dragged over the page (the page's `note`): a cartridge and where to let go of it; after a drop that wasn't a
// game, why not
const Note = ({ note, t }) => (
    <div role="status" className="gb-note">
        <Bits rows={CART} className={note === 'screen' ? 'gb-hop' : ''} />
        <p>{t(`gb.drop.${note}`)}</p>
    </div>
);

export default function GameBoyScreen({ variant, on, view: asked, card, backdrop, contacts, keys, noGL, lit,
    onOpen, onView, onInsert, onEject, onBackdrop, onBrowse, onPower, rom, game, muted, volume = 1, hold, note, onRomFail, link, onUnlink, camera }) {
    const { t, lang, switchTo } = useTranslation('index');
    const root = useRef(null);
    const entries = ENTRIES;
    const view = entries.includes(asked) || asked === 'menu' ? asked : 'menu';   // the chat (the DS's): home instead
    const names = Object.keys(PALETTES[variant]);
    const [palettes, setPalettes] = useState(() => ({ dmg: saved('dmg'), gbc: saved('gbc') }));   // each variant has its own
    const palette = palettes[variant], colors = PALETTES[variant][palette];
    const [boot, setBoot] = useState(false);
    const [sel, setSel] = useState(0);      // the home's entry under the cursor: it shows big above the dock
    const [page, setPage] = useState(0);    // the project showing
    const [shelf, setShelf] = useState(0);  // the cartridge under the cursor on the shelf
    const selRef = useRef(0);
    const went = useRef(0);                 // which way the cursor last went (home and projects): the new one slides in from there
    const slid = useRef(false);             // ...on the render right after the move only (not as a view opens)
    const armed = useRef(false);            // a dock tap on the entry already chosen opens it (else it only chooses it)
    const swipe = useRef(null);
    const cur = useRef(null);               // the item the cursor is on
    const came = useRef(view);              // the view before this one: back home, the cursor is on its entry
    const job = JOBS[card];
    selRef.current = sel;
    const lcd = useRef(null);
    const [camAct, setCamAct] = useState(null);   // what A does on the camera
    const sound = useRef();
    sound.current = { muted, hold, volume };
    // a blip (blip.js) for a press on the menu: none for a held key's repeats (`quiet` while they run), nor while the page
    // holds the screen (a game has its own sound: presses go to it then)
    const quiet = useRef(false);
    const beep = kind => { if (!quiet.current && !hold) blip(kind, muted ? 0 : volume); };

    const back = () => {
        if (view !== 'menu') beep('back');
        onView('menu');
    };
    const open = key => { beep('select'); onOpen(key); };
    const active = () => {
        const el = document.activeElement;
        return root.current.contains(el) && !el.matches('.gb-item, input') ? el : null;
    };
    // where the cursor is: on the focused item (focus events don't come while the window isn't focused), else where it
    // was, else on the first item showing
    const cursor = () => {
        const el = document.activeElement;
        if (el?.matches('.gb-item') && root.current.contains(el)) mark(cur, el);
        if (!cur.current?.offsetParent) mark(cur, shown(root.current)[0] ?? null);
        return cur.current;
    };
    const onto = el => {
        if (!el) return;
        el.focus({ preventScroll: true });
        mark(cur, el);
    };

    useEffect(() => { if (view !== asked) onView(view); }, [view, asked, onView]);

    // a cartridge dropped on it (`rom`): the game plays on the LCD in place of the menu (components/emu, loaded then), its
    // buttons the page's through `game`. Muted, or paused while the tab is hidden or the page holds it (`hold`: browsing
    // consoles, the fireworks); stopped and let go when it goes (switched off, ejected, another console)
    const tune = gb => {
        gb.level(sound.current.muted ? 0 : sound.current.volume);
        if (document.hidden || sound.current.hold) gb.pause();
        else gb.resume();
    };
    useEffect(() => {
        if (!on || !rom) return;
        // (the canvas as it is now: gone by the time the emulator loads, it's not started at all)
        let gb = null, gone = false;
        const seen = () => gb && tune(gb), canvas = lcd.current;
        import('./emu/gb').then(({ play }) => !gone && play(rom.data, canvas)).then(started => {
            if (!started) return;
            if (gone) return started.stop();
            gb = game.current = started;
            tune(gb);
        }, () => !gone && onRomFail());
        document.addEventListener('visibilitychange', seen);
        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', seen);
            if (game.current === gb) game.current = null;
            gb?.stop();
        };
    }, [on, rom]);   // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (game.current) tune(game.current); }, [muted, hold, volume, game]);

    // power on: the boot plays from when the screen can first be seen (`lit`: Handheld shows it a moment after the
    // switch, later after a change of console; without WebGL at once)
    const due = useRef(false);
    useLayoutEffect(() => {
        due.current = on && !reduced();
        if (!on) setBoot(false);
    }, [on]);
    useLayoutEffect(() => {
        if (!lit || !due.current) return;
        due.current = false;
        setBoot(true);
    }, [on, lit]);
    useEffect(() => {
        if (!boot) return;
        const id = setTimeout(() => setBoot(false), 1500);
        return () => clearTimeout(id);
    }, [boot]);
    // switched off, it keeps its picture while Handheld fades the screen out (100 ms), then shows the LCD's own colour
    const [fading, setFading] = useState(false);
    useLayoutEffect(() => {
        if (on) return;
        setFading(true);
        const id = setTimeout(() => setFading(false), 120);
        return () => clearTimeout(id);
    }, [on]);

    // a view (or a project) opens with the cursor on its first item (home: on the entry of the view it came back from).
    // Focus goes there too when it was on the screen (or nowhere), so the keyboard carries on from it
    const opened = useRef(false);
    useLayoutEffect(() => {
        if (!on) return;
        const i = Math.max(0, entries.indexOf(came.current));
        came.current = view;
        const el = view === 'menu' ? root.current.querySelector(`[data-i="${i}"]`) : shown(root.current)[0];
        if (view === 'menu') { selRef.current = i; setSel(i); }
        mark(cur, el ?? null);
        const focused = document.activeElement;
        if (opened.current && el && (!focused || focused === document.body || root.current.contains(focused))) el.focus({ preventScroll: true });
        opened.current = true;
    }, [on, view, card, page, entries]);

    const choose = i => {
        if (i === selRef.current) return;
        went.current = Math.sign(i - selRef.current);
        slid.current = true;
        selRef.current = i;
        setSel(i);
    };
    const flip = (by, held) => { beep('move'); went.current = held ? 0 : by; slid.current = true; setPage(p => (p + by + PROJECTS.length) % PROJECTS.length); };
    // the d-pad: the cursor goes to the next item (on a grid, `data-cols`, up and down go a row). While the next one is out
    // of sight, or the cursor would wrap round with more to read, the view scrolls instead
    const move = dir => {
        const items = shown(root.current), at = cursor(), i = items.indexOf(at);
        const by = dir === 'up' || dir === 'left' ? -1 : 1, vertical = dir === 'up' || dir === 'down';
        const cols = vertical ? +(at?.closest('[data-cols]')?.dataset.cols ?? 1) : 1;
        const j = i < 0 ? 0 : (i + by * cols + items.length) % items.length;
        const pane = [...root.current.querySelectorAll('.screen-scroll')].find(el => el.offsetParent);
        if (vertical && pane) {
            const room = by > 0 ? pane.scrollHeight - pane.clientHeight - pane.scrollTop > 1 : pane.scrollTop > 0;
            const box = pane.getBoundingClientRect(), r = items[j]?.getBoundingClientRect();
            const away = !r || !pane.contains(items[j]) || (by > 0 ? r.top >= box.bottom || j <= i : r.bottom <= box.top || j >= i);
            if (room && away) return pane.scrollBy({ top: by * 33, behavior: reduced() ? 'auto' : 'smooth' });
        }
        onto(items[j]);
    };
    // the options that step through values: left and right go back and on, A on
    const backdrops = Object.keys(BACKDROPS);
    const pickPalette = name => {
        setPalettes(all => ({ ...all, [variant]: name }));
        try { localStorage.setItem(STORE[variant], name); } catch {}
    };
    const cycles = {
        palette: by => { beep('toggle'); pickPalette(turn(names, palette, by)); },
        room: by => { beep('toggle'); onBackdrop(turn(backdrops, backdrop, by)); },
        lang: () => { beep('toggle'); switchTo(lang === 'it' ? 'en' : 'it'); },
    };
    // the console's buttons (and the keyboard, through the page): A presses what the cursor's on, B goes back (the chat's
    // pad first), Start goes home, Select opens the options. Left and right page the projects and step the options; on the
    // home the d-pad runs along the dock. During the boot, any of them skips it
    useEffect(() => {
        const act = (name, dir, held) => {
            if (link) return name === 'btn_b' && onUnlink();   // the link cable has the screen: B unplugs it
            if (!on || rom) return;
            if (boot) return setBoot(false);
            if (name === 'dpad') {
                const by = dir === 'up' || dir === 'left' ? -1 : 1, across = dir === 'left' || dir === 'right';
                if (view === 'menu') {
                    if (!across) return;
                    const i = (selRef.current + by + entries.length) % entries.length;
                    choose(i);
                    went.current = held ? 0 : by;   // (a held arrow runs along the dock without the slide, so it lands)
                    beep('move');
                    return onto(root.current.querySelector(`[data-i="${i}"]`));
                }
                if (view === 'projects' && across) return flip(by, held);
                const cycle = view === 'themes' && across && cycles[cursor()?.dataset.cycle];
                if (cycle) return cycle(by);
                beep('move');
                return move(dir);
            }
            // A: what the cursor's on, or a focused control that isn't an item (the header's back, a link the keyboard is on)
            if (name === 'btn_a') (active() ?? cursor())?.click();
            if (name === 'btn_b') back();
            if (name === 'btn_start') back();
            if (name === 'btn_select' && view !== 'themes') { beep('select'); onView('themes'); }
        };
        const press = keys.current = (name, dir, held) => {
            quiet.current = !!held;
            try { return act(name, dir, held); } finally { quiet.current = false; }
        };
        return () => { if (keys.current === press) keys.current = null; };
    });

    if (!on && !fading) return null;   // off: the LCD's own colour (.gb)
    // a game: its 160x144 (on the original, in the LCD's shades: .gb-ink)
    if (rom) return (
        <div ref={root} className="gb-lcd gb-play" style={vars(colors)}>
            <Ink variant={variant} colors={colors} />
            <canvas ref={lcd} width="160" height="144" role="img" aria-label={t('gb.game')} className={`block h-full w-full [image-rendering:pixelated] ${variant === 'dmg' ? 'gb-ink' : ''}`} />
            <div key={`${!!link}`} aria-hidden="true" className="gb-fade" />
            {link && <LinkScreen {...link} t={t} onStop={onUnlink} level={muted ? 0 : volume} />}
            {note && <Note note={note} t={t} />}
        </div>
    );

    const external = { target: '_blank', rel: 'noopener noreferrer' };
    // a row of a list: under the cursor it lights up, a hand pointing at it
    const row = (key, i, children, props) => {
        const Tag = props.href ? 'a' : 'button';
        return (
            <Tag key={key} type={props.href ? undefined : 'button'} className="gb-item gb-row settle" style={{ '--i': i }} {...props}>
                <Bits rows={GLYPHS.hand} className="gb-hand" />{children}
            </Tag>
        );
    };
    // an option: ◀ value ▶ (a tap on an arrow steps that way, on the rest of the row onwards)
    const step = (key, by) => e => { e.preventDefault(); e.stopPropagation(); cycles[key](by); };
    const option = (key, i, label, now, props = {}) => row(key, i, <>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span aria-hidden="true" onClick={step(key, -1)} className="gb-arrow"><Bits rows={GLYPHS.prev} /></span>
        {now}
        <span aria-hidden="true" onClick={step(key, 1)} className="gb-arrow"><Bits rows={GLYPHS.next} /></span>
    </>, { 'data-cycle': key, onClick: () => cycles[key](1), ...props });
    const action = (key, i, label, props) => row(key, i, <><span className="min-w-0 flex-1 truncate">{label}</span><Bits rows={GLYPHS.next} /></>,
        { ...props, onClick: e => { beep('select'); props.onClick(e); } });
    const project = PROJECTS[page];
    const entry = entries[sel] ?? entries[0];
    const from = slide(slid.current ? went.current : 0);
    slid.current = false;
    const title = key => (key === 'themes' ? t('gb.options') : t(`tabs.${key}`));

    return (
        <div ref={root} className="gb-lcd" style={vars(colors)}
            onPointerOver={e => {
                // a mouse moves the cursor too (not out of a field being typed in; a finger chooses with its tap)
                const el = e.pointerType !== 'touch' && e.target.closest?.('.gb-item');
                if (el && el !== document.activeElement && !document.activeElement?.matches('input')) el.focus({ preventScroll: true });
            }}
            onFocusCapture={e => { if (e.target.matches?.('.gb-item')) mark(cur, e.target); }}
            onPointerDownCapture={() => boot && setBoot(false)}>
            <Ink variant={variant} colors={colors} />

            <div className="gb-head">
                {view !== 'menu' && <button type="button" onClick={back} aria-label={t('back')} className="gb-back"><Bits rows={GLYPHS.back} /></button>}
                <h2 className="truncate">{view === 'menu' ? 'Alessio Giacobbe' : title(view)}</h2>
                {view === 'menu' && <Clock />}
            </div>

            <>
                {view === 'menu' && (
                    <nav aria-label={t('gb.menu')} className="flex min-h-0 flex-1 flex-col">
                        {/* the entry under the cursor, big (a tap opens it); the d-pad slides the next one in */}
                        <div aria-hidden="true" onClick={() => open(entry)} className="gb-hero">
                            <div key={sel} className={`flex flex-col items-center ${from}`}>
                                <span className="gb-plate h-[36px] w-[36px]"><Bits rows={ICONS[entry]} scale={2} className="gb-hop" /></span>
                                <p className="mt-[4px] text-[22px] leading-[23px]">{title(entry)}</p>
                                <p className="gb-dim">{t(`gb.help.${variant === 'dmg' && entry === 'themes' ? 'themes_dmg' : entry}`)}</p>
                            </div>
                        </div>
                        <div data-cols={entries.length} className="gb-dock">
                            {entries.map((key, i) => (
                                <button key={key} type="button" data-i={i} aria-label={title(key)} className="gb-item gb-tile settle" style={{ '--i': i }}
                                    onFocus={() => choose(i)}
                                    onPointerDown={() => { armed.current = selRef.current === i; }}
                                    onClick={e => { if (!e.detail || armed.current) open(key); else { beep('move'); choose(i); onto(e.currentTarget); } }}>
                                    <Bits rows={ICONS[key]} />
                                </button>
                            ))}
                        </div>
                    </nav>
                )}

                {/* a project a page: the arrows (the d-pad's left and right, or a swipe) turn them */}
                {view === 'projects' && (
                    <div className="flex min-h-0 flex-1 flex-col"
                        onPointerDown={e => { swipe.current = [e.clientX, e.clientY]; }}
                        onPointerUp={e => {
                            if (!swipe.current) return;
                            const dx = e.clientX - swipe.current[0], dy = e.clientY - swipe.current[1], k = root.current.offsetWidth / root.current.getBoundingClientRect().width;
                            swipe.current = null;
                            if (Math.abs(dx * k) > 24 && Math.abs(dx) > Math.abs(dy) * 1.5) flip(dx < 0 ? 1 : -1);
                        }}>
                        <div className="gb-band flex h-[19px] shrink-0 items-center gap-1 px-1">
                            <button type="button" onClick={() => flip(-1)} aria-label={t('gb.prev')} className="gb-turn"><Bits rows={GLYPHS.back} /></button>
                            <h3 key={page} className={`gb-label mx-auto min-w-0 self-center truncate ${from}`}>{t(project.title)}</h3>
                            <button type="button" onClick={() => flip(1)} aria-label={t('gb.next')} className="gb-turn"><Bits rows={GLYPHS.send} /></button>
                        </div>
                        <div key={page} className={`flex min-h-0 flex-1 flex-col ${from}`}>
                            <ScrollPane><p className="px-1.5 py-1">{t(project.description)}</p></ScrollPane>
                            <div className="flex shrink-0 flex-wrap gap-1 px-1.5 pb-1.5 pt-0.5">
                                {project.links.map(link => (
                                    <a key={link.link} href={link.link} {...external} onClick={() => beep('select')} className="gb-item gb-btn">
                                        {link.icon === 'arrowUpRight' ? t('gb.website') : LINK_LABELS[link.icon]}<Bits rows={GLYPHS.link} />
                                    </a>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* the jobs are cartridges: with one in, its title card and story; else the shelf, where A puts one in */}
                {view === 'work' && (job ? (
                    <ScrollPane key={`work:${card}`}>
                        <div className="flex flex-col gap-1.5 pb-1.5">
                            <div className="gb-band settle flex items-center gap-2 px-1.5 py-[5px]">
                                <span className="gb-plate p-px"><Pixels src={job.icon} bg={job.iconBg} size={32} /></span>
                                <span className="flex min-w-0 flex-col items-start gap-[3px]">
                                    <h3 className="gb-label max-w-full truncate">{t(job.title)}</h3>
                                    <span className="gb-chip">{period(job, t('present'))}</span>
                                </span>
                            </div>
                            <p className="settle gb-dim px-1.5" style={{ '--i': 1 }}>{job.role.toLowerCase()}</p>
                            <div className="settle flex gap-1 px-1.5" style={{ '--i': 2 }}>
                                <button type="button" onClick={() => { beep('back'); onEject(); }} className="gb-item gb-btn"><Bits rows={GLYPHS.eject} />{t('eject')}</button>
                                {job.url && <a href={job.url} {...external} onClick={() => beep('select')} className="gb-item gb-btn">{t('gb.website')}<Bits rows={GLYPHS.link} /></a>}
                            </div>
                            {job.details?.map((detail, i) => (
                                <p key={detail} className="settle flex gap-1.5 px-1.5" style={{ '--i': i + 3 }}><Bits rows={GLYPHS.bullet} className="mt-[4px]" />{t(detail)}</p>
                            ))}
                        </div>
                    </ScrollPane>
                ) : (
                    <div className="flex min-h-0 flex-1 flex-col items-center px-1.5 pt-[7px]">
                        <div className="gb-shelf">
                            {JOBS.map((item, i) => (
                                <button key={item.title} type="button" onClick={() => { beep('select'); onInsert(i); }} onFocus={() => setShelf(i)}
                                    aria-label={`${t(item.title)}, ${period(item, t('present'))}`} className="gb-item gb-cart settle" style={{ '--i': i }}>
                                    <Bits rows={CART} />
                                    <Pixels src={item.icon} bg={item.iconBg} size={16} className="absolute left-[6px] top-[10px]" />
                                </button>
                            ))}
                        </div>
                        <div key={shelf} aria-hidden="true" className="flex w-full flex-col items-center pt-[5px] text-center">
                            <h3 className="gb-label max-w-full self-center truncate">{t(JOBS[shelf].title)}</h3>
                            <p className="mt-[2px] max-w-full truncate">{JOBS[shelf].role.toLowerCase()}</p>
                            <p className="gb-dim">{period(JOBS[shelf], t('present'))}</p>
                        </div>
                        <p className="gb-dim mt-auto pb-1 text-center">{t('gb.carts_hint')}</p>
                    </div>
                ))}

                {/* the tools */}
                {view === 'stack' && (
                    <ScrollPane>
                        <ul className="grid grid-cols-[81px_1fr] py-1">
                            {STACK.map((item, i) => (
                                <li key={item.title} className="settle flex h-[12px] items-center gap-1 whitespace-nowrap px-1" style={{ '--i': i }}><Bits rows={GLYPHS.bullet} />{t(item.title)}</li>
                            ))}
                        </ul>
                    </ScrollPane>
                )}

                {/* the camera (`camera`, the page's): its cartridge floats beside the console, to drag in or put in with A; in, it
                    takes over the view */}
                {view === 'camera' && (camera.ready ? (
                    <Suspense fallback={null}>
                        <GameBoyCamera t={t} icon={ICONS.camera} colors={colors} on={on && lit && !camera.hold} level={muted ? 0 : volume}
                            printing={camera.printing} onPrint={camera.onPrint} onAct={setCamAct} />
                    </Suspense>
                ) : (
                    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[5px] px-2 text-center">
                        <span className="gb-plate h-[36px] w-[36px]"><Bits rows={ICONS.camera} scale={2} className="gb-hop" /></span>
                        <p className="mt-[3px]">{t('gb.camera.hint')}</p>
                        <button type="button" onClick={() => { beep('select'); onInsert(camera.i); }} className="gb-item gb-btn">{t('gb.camera.insert')}<Bits rows={GLYPHS.next} /></button>
                    </div>
                ))}

                {view === 'contacts' && (
                    <ScrollPane>
                        <div className="flex flex-col gap-1.5 p-1.5">
                            <div data-cols="2" className="grid grid-cols-2 gap-[5px]">
                                {[
                                    ['mail', GLYPHS.mail, t('email_me'), { href: `mailto:${contacts.email}` }],
                                    ['cv', GLYPHS.doc, 'CV', { href: contacts.cv, download: true, 'aria-label': t('download_cv') }],
                                    ['github', GLYPHS.code, 'GitHub', { href: contacts.github, ...external }],
                                    ['linkedin', GLYPHS.person, 'LinkedIn', { href: contacts.linkedin, ...external }],
                                ].map(([key, glyph, label, props], i) => (
                                    <a key={key} className="gb-item gb-big settle" style={{ '--i': i }} onClick={() => beep('select')} {...props}>
                                        <Bits rows={glyph} scale={2} />
                                        <span className="max-w-full truncate">{label}</span>
                                    </a>
                                ))}
                            </div>
                            <p className="settle" style={{ '--i': 4 }}>{t('hero_sub')}</p>
                            <p className="settle gb-dim" style={{ '--i': 5 }}>{t('contact_lead')}</p>
                            <p className="settle gb-label self-start [overflow-wrap:anywhere]" style={{ '--i': 6 }}>{contacts.email}</p>
                        </div>
                    </ScrollPane>
                )}

                {/* ◀ value ▶: the d-pad's left and right step a setting, A goes on to its next value */}
                {view === 'themes' && (
                    <ScrollPane>
                        <div className="flex flex-col gap-1.5 p-1">
                            <div className="flex flex-col">
                                {option('palette', 1, t(variant === 'dmg' ? 'gb.lcd' : 'gb.colours'), <>
                                    <span aria-hidden="true" className="flex">{colors.map(c => <span key={c} className="h-[5px] w-[3px]" style={{ background: c }} />)}</span>
                                    <span className="truncate">{t(`gb.palettes.${palette}`)}</span>
                                </>)}
                                {option('room', 2, t('theme_backdrop'), <span className="truncate">{t(`backdrops.${backdrop}`)}</span>)}
                                {/* a link to the other locale's page, switched in place (a modified click still opens it) */}
                                {option('lang', 3, t('gb.language'), <span className="truncate">{lang === 'it' ? 'Italiano' : 'English'}</span>, {
                                    href: lang === 'it' ? '/' : '/it',
                                    onClick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); cycles.lang(); },
                                })}
                                {action('consoles', 4, t('browse_consoles'), { onClick: onBrowse })}
                                {!noGL && action('power', 5, t('gb.power_off'), { onClick: onPower })}
                            </div>
                        </div>
                    </ScrollPane>
                )}

                {/* the bottom bar: what the buttons do here (home: what's behind the entry; projects: which page) */}
                <div className="gb-foot">
                    {view === 'menu' ? <>
                        <Key k="A" /><span>{t('gb.keys.open')}</span>
                        {COUNTS[entry] && <span className="ml-auto truncate">{t(`gb.count.${entry}`, { n: COUNTS[entry] })}</span>}
                    </> : <>
                        {view === 'camera' && camera.ready ? camAct && <><Key k="A" /><span>{t(`gb.camera.${camAct}`)}</span></> : ACTS[view] && <><Key k="A" /><span>{t(`gb.keys.${view === 'work' && job ? 'select' : ACTS[view]}`)}</span></>}
                        <Key k="B" /><span>{t('gb.keys.menu')}</span>
                        {view === 'projects' && (
                            <span role="img" aria-label={t('gb.page', { n: page + 1, total: PROJECTS.length })} className="ml-auto flex gap-[2px]">
                                {PROJECTS.map((item, k) => <span key={item.title} className={`gb-dot ${k === page ? 'is-on' : ''}`} />)}
                            </span>
                        )}
                    </>}
                </div>
            </>

            {boot && <Boot variant={variant} />}
            {link && <LinkScreen {...link} t={t} onStop={onUnlink} level={muted ? 0 : volume} />}
            {note && <Note note={note} t={t} />}
            {/* a palette fade (through the shades to the lightest and back) as a view opens, the boot ends or the link cable's screen goes */}
            <div key={`${view}:${view === 'work' ? card : ''}:${boot}:${!!link}`} aria-hidden="true" className="gb-fade" />
        </div>
    );
}
