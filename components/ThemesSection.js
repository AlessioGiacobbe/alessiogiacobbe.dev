import { useEffect, useState } from 'react';
import useTranslation from '../i18n';
import { FiChevronsRight } from 'react-icons/fi';
import { LuDices } from 'react-icons/lu';
import { BACKDROPS, backdropSwatch } from './backdrop';

// the handheld's sixteen "favourite colours": the one you pick recolours the menu (cursor, icons, links, scroll bar)
export const THEMES = {
    gray: '#61829a', brown: '#ba4900', red: '#fb0018', pink: '#fb8afb',
    orange: '#fb9200', yellow: '#f3e300', lime: '#aafb00', green: '#00fb00',
    dark_green: '#00a238', sea_green: '#49db8a', turquoise: '#30baf3', blue: '#0059f3',
    dark_blue: '#000092', purple: '#8a00d3', violet: '#d300eb', magenta: '#fb0092',
};
export const DEFAULT_THEME = 'blue';

// the console's own colour: shell, buttons, and the letters printed on them
export const SHELLS = {
    black: { body: '#1d1e22', button: '#0e0e10', text: '#e8e8e8' },
    white: { body: '#eceef0', button: '#dcdfe2', text: '#59606a' },
    ice_blue: { body: '#b5cfe8', button: '#dfe8f2', text: '#4d6985' },
    navy: { body: '#1f2b4d', button: '#141b31', text: '#d7dce6' },
    pink: { body: '#f2bccb', button: '#f7e2e9', text: '#a35d72' },
    coral: { body: '#ef857c', button: '#f5d2ce', text: '#9a3f37' },
    red: { body: '#b3172b', button: '#18181b', text: '#e8e8e8' },
    silver: { body: '#c3c7cd', button: '#9ca1a9', text: '#30343a' },
    cobalt: { body: '#1f4fa8', button: '#18181b', text: '#e8e8e8' },
    rose: { body: '#b98d93', button: '#dcc3c6', text: '#5e3a40' },
    // the colours of two special editions, without their artwork: gold, and yellow
    gold: { body: '#c8a449', button: '#dcc27a', text: '#5c4514' },
    yellow: { body: '#f3cf3c', button: '#f8e690', text: '#7a5b00' },
};
export const DEFAULT_SHELL = 'black';

// the Game Boy's: the original's grey (its own model, `dmg`), then the Color's. Shell, the lens round the screen, A and B,
// the d-pad, the rubber Start and Select, the printing
const COLOR = { model: 'gbc', bezel: '#0b0c12', button: '#2a2b30', dpad: '#2a2b30', rubber: '#2b2d33', print: '#141418' };   // (its print: the speaker's holes)
export const GB_SHELLS = {
    dmg: { model: 'dmg', body: '#c4bebb', bezel: '#8c868b', button: '#a0295c', dpad: '#333336', rubber: '#827a7e', print: '#2d3a8c' },
    berry: { ...COLOR, body: '#c4103a' },
    grape: { ...COLOR, body: '#4a3f91' },
    kiwi: { ...COLOR, body: '#78d23a' },
    dandelion: { ...COLOR, body: '#f0c43a' },
    teal: { ...COLOR, body: '#1f8fb7' },
    atomic_purple: { ...COLOR, body: '#7f6bbf' },   // ponytail: opaque, the real one is see-through
};
export const DEFAULT_GB_SHELL = 'dmg';

// --ds-accent is the colour itself; --ds-ink is the same hue darkened (light colours only) until it reads on white
// and carries white text: its luminance is capped at 0.18, about 4.5:1 against white
export function paint(name) {
    const hex = THEMES[name] ?? THEMES[DEFAULT_THEME];
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const luminance = rgb.reduce((sum, c, i) => sum + [0.2126, 0.7152, 0.0722][i] * c ** 2.2, 0);
    const f = Math.min(1, (0.18 / luminance) ** (1 / 2.2));
    const root = document.documentElement.style;
    root.setProperty('--ds-accent', hex);
    root.setProperty('--ds-ink', `rgb(${rgb.map(c => Math.round(c * f * 255)).join(' ')})`);
}

// the visitor's name in the chat: saved on Enter or leaving the field, or a random one from the dice. onNick(name)
// returns an error key (too short, a rude word), and the field goes back to the saved name
function NameField({ nick, onNick }) {
    const { t } = useTranslation('index');
    const [draft, setDraft] = useState(nick);
    const [error, setError] = useState(null);
    useEffect(() => setDraft(nick), [nick]);
    const save = name => {
        const problem = onNick(name);
        setError(problem);
        if (problem) setDraft(nick);
    };
    return (
        <div className="flex w-full flex-col gap-1">
            <label htmlFor="ds-name" className="pixel text-[12px] text-muted">{t('theme_name')}</label>
            <div className="flex gap-1.5">
                <input id="ds-name" value={draft} maxLength={16} autoComplete="off" spellCheck={false} enterKeyHint="done"
                    onChange={e => { setDraft(e.target.value); setError(null); }}
                    onBlur={() => draft !== nick && save(draft)}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(nick); e.currentTarget.blur(); } }}
                    aria-invalid={!!error} aria-describedby={error ? 'ds-name-error' : undefined}
                    className="pixel h-7 min-w-0 flex-1 rounded-[4px] border border-[#6f757d] bg-white px-2 text-[14px] text-[var(--ds-ink)] shadow-[inset_0_1px_2px_rgb(0_0_0/0.15)] focus:border-[var(--ds-ink)] focus:outline-none focus:shadow-[0_0_0_1px_var(--ds-accent)]" />
                <button type="button" onClick={() => save()} aria-label={t('name_random')} title={t('name_random')} className="ds-btn h-7 w-8">
                    <LuDices size={15} strokeWidth={2.25} aria-hidden="true" />
                </button>
            </div>
            {error && <p id="ds-name-error" role="alert" className="settle text-[11px] font-bold text-[#b3261e]">{t(error)}</p>}
        </div>
    );
}

// the visitor's name in the chat, the menu's favourite colour (4x4, as in a handheld's settings), the console (picked
// in a carousel of consoles: onBrowse), the room behind
export default function ThemesSection({ theme, shell, backdrop, nick, onNick, onTheme, onBrowse, onBackdrop }) {
    const { t } = useTranslation('index');
    const palette = (label, names, value, onPick, swatch, cols, from, key = 'colors') => (
        <div className="flex w-full flex-col gap-1">
            <p className="pixel text-[12px] text-muted">{label}: <span className="text-[var(--color-ink)]">{t(`${key}.${value}`)}</span></p>
            <div role="radiogroup" aria-label={label} className={`grid w-full gap-1.5 ${cols}`}>
                {names.map((name, i) => (
                    <button key={name} type="button" role="radio" aria-checked={value === name} aria-label={t(`${key}.${name}`)}
                        onClick={() => onPick(name)} className="ds-panel ds-swatch settle" style={{ '--i': from + i, ...swatch(name) }} />
                ))}
            </div>
        </div>
    );
    return (
        <div className="flex flex-col gap-2.5 px-6 py-2.5">
            <NameField nick={nick} onNick={onNick} />
            {palette(t('theme_menu'), Object.keys(THEMES), theme, onTheme, name => ({ '--swatch': THEMES[name] }), 'grid-cols-4', 0)}
            <div className="flex w-full flex-col gap-1">
                <p className="pixel text-[12px] text-muted">{t('theme_console')}: <span className="text-[var(--color-ink)]">{t(`colors.${shell}`)}</span></p>
                <button type="button" onClick={onBrowse} className="ds-panel ds-slot settle h-9" style={{ '--i': 16 }}>
                    <span aria-hidden="true" className="flex gap-px">
                        {Object.entries(SHELLS).map(([name, { body }]) => (
                            <span key={name} className={`h-4 w-1.5 rounded-[2px] border border-black/30 ${name === shell ? 'scale-125' : ''}`} style={{ background: body }} />
                        ))}
                    </span>
                    <span className="pixel flex-1 whitespace-nowrap text-left text-[13px]">{t('browse_consoles')}</span>
                    <FiChevronsRight size={14} strokeWidth={2.5} className="text-[var(--ds-ink)]" aria-hidden="true" />
                </button>
            </div>
            {palette(t('theme_backdrop'), Object.keys(BACKDROPS), backdrop, onBackdrop, name => ({ background: backdropSwatch(name) }), 'grid-cols-7', 17, 'backdrops')}
        </div>
    );
}
