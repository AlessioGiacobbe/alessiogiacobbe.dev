import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useTranslation from '../i18n';
import { FiMail, FiFileText, FiGithub, FiLinkedin, FiPower, FiChevronLeft, FiFolder, FiBriefcase, FiLayers, FiZap, FiAtSign, FiGlobe, FiDroplet, FiUpload, FiMessageSquare } from 'react-icons/fi';
import Handheld from '../components/Handheld';
import SpeechBubble from '../components/SpeechBubble';
import ProjectsSection from '../components/ProjectsSection';
import WorkSection, { JOBS, cardLabel } from '../components/WorkSection';
import StackSection from '../components/StackSection';
import ScrollPane from '../components/ScrollPane';
import ThemesSection, { DEFAULT_THEME, DEFAULT_SHELL, THEMES, SHELLS, paint } from '../components/ThemesSection';
import { BACKDROPS, DEFAULT_BACKDROP } from '../components/backdrop';

// the chat loads when it's opened, not with the page; so do the fireworks
const ChatSection = lazy(() => import('../components/ChatSection'));
const Fireworks = lazy(() => import('../components/Fireworks'));
const FIREWORKS = /\/fireworks$/;   // /fireworks and /it/fireworks

const EMAIL = 'giacobbealessio@gmail.com';
const GITHUB = 'https://github.com/AlessioGiacobbe';
const LINKEDIN = 'https://www.linkedin.com/in/giacobbe-alessio';
const CV = '/Alessio Giacobbe CV.pdf';

// A screen is laid out at 320x240 (a handheld's 4:3, DS-menu style); Handheld adopts the outer div into the 3D model
// and zooms the inner one to fit. Without WebGL both screens stay here, stacked flat.
// The wrapper div is the screen's home: keep it its only child.
function Screen({ screenRef, className = '', children }) {
    return (
        <div>
            <div ref={screenRef} className="w-[min(480px,calc(100vw-2rem))]">
                <div className={`ds relative flex aspect-[4/3] w-full flex-col overflow-hidden ${className}`}>{children}</div>
            </div>
        </div>
    );
}

// status-bar clock: client only, so the server never renders a stale time
function Clock() {
    const [now, setNow] = useState(null);
    useEffect(() => {
        const tick = () => setNow(new Date());
        tick();
        const id = setInterval(tick, 15000);
        return () => clearInterval(id);
    }, []);
    if (!now) return null;
    const pad = n => String(n).padStart(2, '0');
    return <span className="num">{pad(now.getHours())}:{pad(now.getMinutes())}&ensp;{pad(now.getDate())}/{pad(now.getMonth() + 1)}</span>;
}

// the status bar's battery is the host's: four bars, red when low, a bolt while charging (full where unsupported)
function Battery({ t }) {
    const [state, setState] = useState(null);
    useEffect(() => {
        let battery;
        const update = () => setState({ level: battery.level, charging: battery.charging });
        navigator.getBattery?.().then(b => {
            battery = b;
            update();
            b.addEventListener('levelchange', update);
            b.addEventListener('chargingchange', update);
        }).catch(() => {});
        return () => {
            battery?.removeEventListener('levelchange', update);
            battery?.removeEventListener('chargingchange', update);
        };
    }, []);
    const level = state?.level ?? 1;
    const bars = Math.max(1, Math.ceil(level * 4));
    return (
        <span className="ds-chip gap-0.5" role="img" aria-label={t('battery', { level: Math.round(level * 100) })}>
            {state?.charging && <FiZap size={9} strokeWidth={3} />}
            <span className={`ds-battery ${bars === 1 && !state?.charging ? 'low' : ''}`}>
                {[0, 1, 2, 3].map(i => <span key={i} className={i < bars ? 'on' : ''} />)}
            </span>
        </span>
    );
}

const SHELL_NAMES = Object.keys(SHELLS), SHELL_LIST = Object.values(SHELLS);

// a press on the device behind an action on the page (Handheld moves the button)
const press = (name, dir) => window.dispatchEvent(new CustomEvent('ds-press', { detail: { name, dir } }));

function Contacts({ t }) {
    return (
        <div className="flex flex-col gap-2 p-2">
            <p className="ds-card settle text-[0.8125rem] font-semibold leading-snug">{t('hero_sub')}</p>
            <div className="ds-card settle" style={{ '--i': 1 }}>
                <p className="text-xs font-bold text-muted">{t('contact_lead')}</p>
                <a href={`mailto:${EMAIL}`} className="mt-0.5 block text-[0.9375rem] font-black text-[var(--ds-ink)] [overflow-wrap:anywhere] hover:underline">{EMAIL}</a>
            </div>
            <div className="settle grid grid-cols-4 gap-2" style={{ '--i': 2 }}>
                <a href={`mailto:${EMAIL}`} className="ds-panel ds-tile"><FiMail size={18} />{t('email_me')}</a>
                <a href={CV} download className="ds-panel ds-tile"><FiFileText size={18} />CV</a>
                <a href={GITHUB} target="_blank" rel="noopener noreferrer" className="ds-panel ds-tile"><FiGithub size={18} />GitHub</a>
                <a href={LINKEDIN} target="_blank" rel="noopener noreferrer" className="ds-panel ds-tile"><FiLinkedin size={18} />LinkedIn</a>
            </div>
        </div>
    );
}

export default function Home({ path }) {
    const { t, lang, switchTo } = useTranslation('index');
    const top = useRef(null);
    const bottom = useRef(null);
    const [view, setView] = useState('menu');
    const title = useRef('');   // the title bar's text: the last view's while it folds away into the menu
    const [open, setOpen] = useState(true);
    const [talking, setTalking] = useState(false);
    const [noGL, setNoGL] = useState(false);
    // without WebGL the screens are a plain page, one that scrolls (on iOS index.html's `edge` holds it still for the scene)
    useEffect(() => { if (noGL) document.documentElement.classList.remove('edge'); }, [noGL]);
    const [ready, setReady] = useState(false);          // the 3D scene is loaded and drawing
    const [theme, setTheme] = useState(DEFAULT_THEME);
    // the job whose card is in each console, by colour (each has its own): another colour picked, its own card is in it
    const [slots, setSlots] = useState({});
    const [shell, setShell] = useState(DEFAULT_SHELL);
    const card = slots[shell] ?? -1;
    const setCard = useCallback(i => setSlots(all => ({ ...all, [shell]: i })), [shell]);
    const shellSlots = useMemo(() => SHELL_NAMES.map(name => slots[name] ?? -1), [slots]);
    const [backdrop, setBackdrop] = useState(DEFAULT_BACKDROP);
    const [browsing, setBrowsing] = useState(false);   // picking a console in the carousel (themes view)
    const [centre, setCentre] = useState(0);           // the console in the carousel's middle
    const [nick, setNick] = useState('');              // the visitor's name in the chat (set in the themes view)
    const [chatTop, setChatTop] = useState(null);      // the top screen's area that shows the chat's history
    const names = useRef(null);                        // chat/src/protocol.js, loaded after the page
    // /fireworks: over the console, at its own address. Opened by ten taps on the head (or its dialogue box). Mounted (in the
    // browser only, hidden) from the fifth tap or the first time it opens, so it's ready to move in at once; `fwShown` once
    // it's all there. `fwLoaded`: the page was loaded there (its cream covers the console until the packs are in)
    const [fw, setFw] = useState(() => FIREWORKS.test(path ?? ''));
    const [fwUsed, setFwUsed] = useState(false);
    useEffect(() => { if (fw) setFwUsed(true); }, [fw]);
    const [fwLoaded, setFwLoaded] = useState(() => FIREWORKS.test(path ?? ''));
    const [fwShown, setFwShown] = useState(false);
    const taps = useRef({ n: 0, at: 0 });
    const [tease, setTease] = useState(0);   // the tap on the head the dialogue box is answering (`taps.<n>`; 0: none)
    const inputs = useRef([]);               // the last ten buttons pressed, for the cheat code
    const years = new Date().getFullYear() - 2019;
    const job = JOBS[card];
    const topic = view === 'menu' ? 'intro' : view === 'work' && job ? 'card' : view;
    if (view !== 'menu') title.current = t(`tabs.${view}`);
    useEffect(() => setTease(0), [topic]);
    useEffect(() => { if (fwShown) setTease(0); }, [fwShown]);   // out of sight, the box goes back to the view's lines
    // the room's grid (globals.css body::before) is under something opaque: the scene's room, or the fireworks' table
    const covered = (ready && !noGL && backdrop !== 'room') || fwShown;
    useEffect(() => { document.documentElement.classList.toggle('covered', covered); }, [covered]);
    const teases = t('taps', {}, { returnObjects: true });
    const teased = tease && typeof teases === 'object' ? teases[tease] : null;
    const cards = useMemo(() => JOBS.map(item => cardLabel(item, t(item.title), t('present'))), [t]);
    const shellNames = useMemo(() => SHELL_NAMES.map(name => t(`colors.${name}`)), [t]);
    const go = useCallback(key => { press('btn_a'); setView(key); }, []);
    // a card goes in (dropped on the console, or tapped in the list): its story opens on the screens
    const insert = useCallback(i => { press('btn_a'); setCard(i); setView('work'); setOpen(true); }, [setCard]);
    const back = useCallback(() => { press('btn_b'); setView('menu'); }, []);
    // the switch slides first, then the console goes off (or on)
    const toggle = useCallback(() => { press('power'); setTimeout(() => setOpen(o => !o), 160); }, []);
    // the cursor: the d-pad moves it over the screen's panels, A picks the one it's on
    const step = useCallback(by => {
        const items = [...bottom.current.querySelectorAll('.ds-panel')];
        const i = items.indexOf(document.activeElement);
        items[i < 0 ? 0 : (i + by + items.length) % items.length]?.focus();
    }, []);
    const button = useCallback((name, dir) => {
        if (name === 'btn_b') setView('menu');
        if (name === 'btn_a' && bottom.current.contains(document.activeElement)) document.activeElement.click();
        if (name === 'dpad') step(dir === 'up' || dir === 'left' ? -1 : 1);
        if (name === 'btn_x') setView('menu');
        if (name === 'btn_y') setView('themes');
    }, [step]);

    const openFireworks = useCallback(() => {
        setFwLoaded(false);
        setFw(true);
        history.pushState({ fireworks: true }, '', `${lang === 'it' ? '/it' : ''}/fireworks`);
    }, [lang]);
    // ↑ ↑ ↓ ↓ ← → ← → B A, on the keyboard (B and A, or Esc and Enter) or on the console's own buttons: the fireworks open.
    // True when this press finished it (the press then does nothing else)
    const cheat = useCallback(input => {
        const typed = (inputs.current = [...inputs.current, input].slice(-10)).join(' ');
        if (typed.endsWith('up up down down')) setFwUsed(true);
        if (typed !== 'up up down down left right left right b a') return false;
        inputs.current = [];
        openFireworks();
        return true;
    }, [openFireworks]);
    // the console's buttons, clicked on the model: the cheat code first
    const pressed = useCallback((name, dir) => cheat(name === 'dpad' ? dir : name.replace('btn_', '')) || button(name, dir), [cheat, button]);
    // back where it was opened from; loaded there, to the console's page
    const closeFireworks = useCallback(() => {
        if (history.state?.fireworks) return history.back();
        history.pushState(null, '', lang === 'it' ? '/it' : '/');
        setFw(false);
    }, [lang]);
    useEffect(() => {
        const onPop = () => {
            setFwLoaded(false);
            setFw(FIREWORKS.test(location.pathname));
        };
        addEventListener('popstate', onPop);
        return () => removeEventListener('popstate', onPop);
    }, []);
    // ten taps on the head or its dialogue box, each soon after the last (from the fifth the fireworks get ready, hidden). Some
    // taps get an answer in the dialogue box (`taps.<n>`); it stays until the next one, or the view changes. The ninth's
    // promises something: while it's up, the next tap opens them, however long it took to read; and it stays up as the
    // console goes (the view's lines come back while it's out of sight)
    const tapHead = () => {
        const tap = taps.current, now = performance.now();
        tap.n = now - tap.at < 1200 || tease === 9 ? tap.n + 1 : 1;
        tap.at = now;
        if (teases[tap.n]) setTease(tap.n);
        if (tap.n === 5) setFwUsed(true);
        if (tap.n !== 10) return;
        tap.n = 0;
        openFireworks();
    };

    // the favourite colour and the console's colour are remembered on this device
    useEffect(() => {
        try {
            const saved = [localStorage.getItem('ds-theme'), localStorage.getItem('ds-shell'), localStorage.getItem('ds-backdrop')];
            if (THEMES[saved[0]]) setTheme(saved[0]);
            if (SHELLS[saved[1]]) setShell(saved[1]);
            if (saved[2] in BACKDROPS) setBackdrop(saved[2]);
            // `#admin=<token>` once (the chat's admin token, chat/README.md): kept on this device and taken off the URL
            const admin = location.hash.match(/^#admin=(.+)$/)?.[1];
            if (admin) { localStorage.setItem('ds-chat-admin', admin); history.replaceState(null, '', location.pathname); }
        } catch {}
    }, []);
    useEffect(() => paint(theme), [theme]);
    // a new visitor gets a random name, like "Curious Otter", kept on this device. The name rules (and the word list) come
    // with the chat's code, loaded after the page
    useEffect(() => {
        import('../chat/src/protocol.js').then(protocol => {
            names.current = protocol;
            let saved = '';
            try { saved = protocol.cleanNick(localStorage.getItem('ds-chat-nick') ?? ''); } catch {}
            if (saved.length < protocol.NICK_MIN || protocol.rude(saved)) saved = protocol.randomNick(document.documentElement.lang);
            setNick(saved);
            try { localStorage.setItem('ds-chat-nick', saved); } catch {}
        }, () => {});
    }, []);
    // a name typed in the themes view (or the dice: no name, a random one). Returns an error key, or null once saved
    const rename = useCallback(name => {
        const protocol = names.current;
        if (!protocol) return null;
        const next = name === undefined ? protocol.randomNick(lang) : protocol.cleanNick(name);
        if (next.length < protocol.NICK_MIN) return 'chat.error_nick';
        if (protocol.rude(next)) return 'chat.error_rude';
        setNick(next);
        try { localStorage.setItem('ds-chat-nick', next); } catch {}
        return null;
    }, [lang]);
    const pick = (key, set) => name => {
        press('btn_a');
        set(name);
        try { localStorage.setItem(key, name); } catch {}
    };
    // a console picked in the carousel: it zooms in and opens
    const pickShell = useCallback(i => {
        setShell(SHELL_NAMES[i]);
        setBrowsing(false);
        try { localStorage.setItem('ds-shell', SHELL_NAMES[i]); } catch {}
    }, []);
    // a console beside it tapped: the carousel (Handheld starts it at that one)
    const browseShells = useCallback(() => setBrowsing(true), []);

    useEffect(() => {
        // the keyboard plays the buttons too: arrows are the d-pad, Enter is A, Esc is B
        const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
        const onKey = e => {
            if (fw) return;   // the fireworks have their own keys
            if (e.target.closest?.('input, textarea')) return;   // typing (the chat) is just typing
            const input = ARROWS[e.key] ?? { a: 'a', A: 'a', Enter: 'a', b: 'b', B: 'b', Escape: 'b' }[e.key];
            if (input && cheat(input)) return e.preventDefault();
            // browsing consoles: arrows move the carousel, Enter picks, Esc puts it back as it was
            if (browsing) {
                if (e.key === 'Escape') setBrowsing(false);
                if (e.key === 'Enter') { e.preventDefault(); pickShell(centre); }
                if (ARROWS[e.key]) { e.preventDefault(); press('dpad', ARROWS[e.key]); }
                return;
            }
            if (e.key === 'Escape') { press('btn_b'); setView('menu'); }
            if (e.key === 'Enter') press('btn_a');
            const dir = ARROWS[e.key];
            if (!dir) return;
            press('dpad', dir);
            // on the menu the arrows move the cursor; elsewhere they keep scrolling
            if (bottom.current.querySelector('.ds-slot')) { e.preventDefault(); button('dpad', dir); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [button, browsing, centre, pickShell, fw, cheat]);

    // the system menu: a long slot panel, two app panels side by side, a second slot, small icons at the bottom
    const panel = (key, className, children, i) => (
        <button type="button" onClick={() => go(key)} className={`ds-panel settle ${className}`} style={{ '--i': i }}>
            {children}
        </button>
    );
    const app = (key, Icon, i) => panel(key, 'ds-app', <>
        <Icon size={24} strokeWidth={2} className="text-[var(--ds-ink)]" />
        <span className="pixel text-[13px]">{t(`tabs.${key}`)}</span>
    </>, i);

    return (
        <>
            <h1 className="visually-hidden">Alessio Giacobbe</h1>

            {!noGL && <Handheld top={top} bottom={bottom} open={open} talking={talking} shells={SHELL_LIST} shellNames={shellNames} shellIndex={SHELL_NAMES.indexOf(shell)} working={view === 'work'} chatting={view === 'chat'} browsing={browsing}
                cards={cards} card={card} slots={shellSlots} backdrop={backdrop} paused={fwShown}
                onToggle={toggle} onButton={pressed} onPickShell={pickShell} onBrowse={browseShells}
                onCentre={setCentre} onInsert={insert} onReady={setReady} onFail={setNoGL} />}

            {/* while three.js and the model load: where the console will be, it's powering on (clear of the window's top and
                bottom: on iOS a fixed element there turns Safari's bars opaque) */}
            {!noGL && (
                <p role="status" className="pointer-events-none fixed inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
                    <span className={`${ready ? 'leave' : 'settle'} pixel rounded-full border border-[#6f757d] bg-white/90 px-4 py-2 text-sm text-[#3a4048] shadow-lg`}>
                        {t('loading')}<span aria-hidden="true" className="blink">_</span>
                    </span>
                </p>
            )}

            {/* browsing consoles the screens are off: how to move and pick (each console has its name under it; the one
                in the middle is announced) */}
            <div className="pointer-events-none fixed inset-x-0 bottom-[6vh] z-10 flex justify-center px-4">
                <p aria-live="polite" className={`${browsing ? 'settle' : 'leave'} rounded-full border border-[#6f757d] bg-white/90 px-4 py-2 text-sm font-bold text-muted shadow-lg`}>
                    <span className="visually-hidden">{shellNames[centre]}. </span>{t('browse_hint')}
                </p>
            </div>

            {/* the screens' homes; with the scene, out of sight below the window (not against its edge: see the chip above) */}
            <div className={noGL ? 'relative flex flex-col items-center gap-4 px-4 py-10' : 'invisible fixed top-full'}>
                <Screen screenRef={top} className={noGL ? 'ds-grid' : ''}>
                    <div className="ds-status pixel">
                        <span className="ds-chip">Alessio</span>
                        <span className="flex items-center gap-1"><span className="ds-chip"><Clock /></span><Battery t={t} /></span>
                    </div>
                    {/* in the chat the top screen shows its history (ChatSection renders into it); the head, small, keeps the
                        strip on the left (Handheld moves it there) */}
                    {view === 'chat' ? <div ref={setChatTop} className={`flex min-h-0 flex-1 flex-col ${noGL ? 'ds-grid' : 'pl-[60px]'}`} /> : <>
                        <div role="img" aria-label={t('portrait_alt')} onClick={tapHead} className="min-h-0 flex-1 touch-manipulation py-1">
                            {noGL && (
                                <img src="/avatar.jpg" alt="" className="mx-auto h-full w-auto rounded-full object-cover" />
                            )}
                        </div>
                        <div className="px-2 pb-2" onClick={tapHead}>
                            <SpeechBubble key={`${lang}:${teased ? `tap${tease}` : topic === 'card' ? `card${card}` : topic}`} lines={teased ? [teased] : t(`talk.${topic}`, { years, company: job && t(job.title), role: job?.role.toLowerCase() }, { returnObjects: true })} onTalking={setTalking} />
                        </div>
                    </>}
                </Screen>

                <Screen screenRef={bottom} className="ds-grid">
                    {/* the title bar folds away in the menu (and the chat, which keeps it for screen readers), so nothing jumps */}
                    <h2 aria-hidden={view === 'menu' || undefined} className={`ds-title pixel ${view === 'menu' || view === 'chat' ? 'is-off' : ''}`}>{title.current}</h2>
                    {/* keyed: a new view starts scrolled to the top and replays its entrance */}
                    {/* the chat: its drawing pad here, its history on the top screen */}
                    {view === 'chat' ? <Suspense fallback={null}><ChatSection t={t} nick={nick} top={chatTop} /></Suspense> : <ScrollPane key={view}>
                        {view === 'menu' && (
                            <div className="grid h-full grid-rows-[52px_58px_52px] content-center gap-1.5 px-6">
                                {panel('contacts', 'ds-slot', <>
                                    <span aria-hidden="true" className="ds-icon pixel">AG</span>
                                    <span className="min-w-0 flex-1 leading-tight">
                                        <span className="pixel block text-[15px]">Alessio Giacobbe</span>
                                        <span className="block truncate text-[11px] font-bold text-muted">{t('role_line', { years })}</span>
                                    </span>
                                    <FiAtSign size={11} strokeWidth={3} className="absolute bottom-1 right-1 text-[#5d636b]" aria-hidden="true" />
                                </>, 0)}
                                <div className="grid grid-cols-3 gap-1.5">
                                    {app('projects', FiFolder, 1)}
                                    {app('work', FiBriefcase, 2)}
                                    {app('chat', FiMessageSquare, 3)}
                                </div>
                                {panel('stack', 'ds-slot', <>
                                    <span aria-hidden="true" className="ds-icon"><FiLayers size={18} strokeWidth={2.25} /></span>
                                    <span className="pixel text-[15px]">{t('tabs.stack')}</span>
                                </>, 4)}
                            </div>
                        )}
                        {view === 'projects' && <ProjectsSection />}
                        {view === 'work' && <WorkSection card={card} onInsert={insert} />}
                        {view === 'stack' && <StackSection />}
                        {view === 'contacts' && <Contacts t={t} />}
                        {view === 'themes' && <ThemesSection theme={theme} shell={shell} backdrop={backdrop} nick={nick} onNick={rename}
                            onTheme={pick('ds-theme', setTheme)} onBrowse={() => { press('btn_a'); setBrowsing(true); }} onBackdrop={pick('ds-backdrop', setBackdrop)} />}
                    </ScrollPane>}
                    {/* the system icons along the bottom edge */}
                    <nav aria-label={t('settings')} className={`ds-icons border-t pt-[3px] ${view === 'menu' ? 'border-transparent' : 'border-[#c9cdd2] bg-white/80'}`}>
                        {/* always there, folded away when not needed (.ds-slide): nothing pops in or jumps */}
                        <span className={`ds-slide ${view === 'menu' ? 'is-off' : ''}`}>
                            <button type="button" onClick={back} className="ds-btn pixel"><FiChevronLeft size={12} strokeWidth={3} />{t('back')}</button>
                        </span>
                        <span className={`ds-slide ${view === 'work' && job ? '' : 'is-off'}`}>
                            <button type="button" onClick={() => { press('btn_a'); setCard(-1); }} className="ds-btn pixel"><FiUpload size={11} strokeWidth={2.5} />{t('eject')}</button>
                        </span>
                        {/* a link to the other locale's page, switched in place (a modified click still opens it) */}
                        <a href={lang === 'it' ? '/' : '/it'} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); switchTo(lang === 'it' ? 'en' : 'it'); }}
                            className="ds-btn pixel min-w-[38px] uppercase" aria-label={lang === 'it' ? 'English' : 'Italiano'}><FiGlobe size={11} strokeWidth={2.5} />{lang === 'it' ? 'en' : 'it'}</a>
                        <button type="button" onClick={() => { press('btn_y'); setView('themes'); }} className="ds-btn" aria-label={t('tabs.themes')}><FiDroplet size={12} strokeWidth={2.5} /></button>
                        <span className="flex-1" />
                        <a href={CV} download onClick={() => press('btn_x')} className="ds-btn pixel" aria-label={t('download_cv')}><FiFileText size={11} strokeWidth={2.5} />CV</a>
                        {!noGL && <button type="button" onClick={toggle} className="ds-btn" aria-label={t('power')}><FiPower size={12} strokeWidth={3} /></button>}
                    </nav>
                </Screen>
            </div>

            {/* loaded at /fireworks, the table covers the page from the first paint, until the fireworks are drawn over it */}
            {fw && fwLoaded && !fwShown && <div className="fireworks scene fixed inset-0 z-30" />}
            {fwUsed && (
                <Suspense fallback={null}>
                    <Fireworks open={fw} onShown={setFwShown} onClose={closeFireworks} onFail={closeFireworks} />
                </Suspense>
            )}
            {import.meta.env.DEV && !fw && (
                <button type="button" onClick={() => openFireworks()} className="pixel fixed bottom-3 right-3 z-20 rounded-full border border-[#6f757d] bg-white/90 px-3 py-1 text-xs">fireworks</button>
            )}
        </>
    );
}
