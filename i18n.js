import { createContext, useContext, useEffect, useState } from 'react';
import en from './locales/en/index.json';
import it from './locales/it/index.json';

// The page's strings, /locales/<lang>/index.json: English at /, Italian at /it (both prerendered, see main.js).
// A first visit to / from an Italian browser goes to /it (worker/index.js), unless the `lang` cookie says otherwise.
const DICTIONARIES = { en, it };
export const langOf = path => (/^\/it(\/|$)/.test(path) ? 'it' : 'en');

// {{var}} in a string, or in each string of an array
const fill = (value, vars) => Array.isArray(value)
    ? value.map(item => fill(item, vars))
    : typeof value === 'string' ? value.replace(/{{\s*(\w+)[^}]*}}/g, (match, name) => (name in vars ? vars[name] : match)) : value;

// t(key, vars, { returnObjects }) as next-translate had it: dotted keys, arrays only with returnObjects, a missing key comes back as is
const translators = {};
const translator = lang => (translators[lang] ??= (key = '', vars, { returnObjects } = {}) => {
    const value = key.split('.').reduce((node, part) => node?.[part], DICTIONARIES[lang]);
    if (typeof value !== 'string' && !(returnObjects && value instanceof Object)) return key;
    return vars ? fill(value, vars) : value;
});

const Lang = createContext();

// Switching language swaps the strings in place (the 3D scene and the open view stay), moves the URL and remembers the choice.
export function LangProvider({ path, children }) {
    const [lang, setLang] = useState(() => langOf(path));
    useEffect(() => {
        const onPop = () => setLang(langOf(location.pathname));
        addEventListener('popstate', onPop);
        return () => removeEventListener('popstate', onPop);
    }, []);
    useEffect(() => { document.documentElement.lang = lang; }, [lang]);
    const switchTo = next => {
        history.pushState(null, '', next === 'it' ? '/it' : '/');
        document.cookie = `lang=${next}; path=/; max-age=31536000; samesite=lax`;
        setLang(next);
    };
    return <Lang.Provider value={{ lang, switchTo }}>{children}</Lang.Provider>;
}

export default function useTranslation() {
    const { lang, switchTo } = useContext(Lang);
    return { t: translator(lang), lang, switchTo };
}
