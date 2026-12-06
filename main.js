import { hydrate, render } from 'preact';
import './styles/fonts.css';
import './styles/globals.css';
import Home from './pages/index';
import { LangProvider, langOf } from './i18n';

const App = ({ path }) => <LangProvider path={path}><Home path={path} /></LangProvider>;

// The build prerenders / (en) and /it (it) into index.html's #app (vite.config.js) and the browser hydrates that;
// the dev server doesn't prerender, so there it renders from scratch.
if (typeof window !== 'undefined') (import.meta.env.DEV ? render : hydrate)(<App path={location.pathname} />, document.getElementById('app'));

export async function prerender({ url }) {
    const { renderToString } = await import('preact-render-to-string');
    return { html: renderToString(<App path={url} />), head: { lang: langOf(url) } };
}
