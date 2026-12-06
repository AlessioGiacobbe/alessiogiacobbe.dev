// The site is static (Vite's dist/, see wrangler.jsonc); this Worker sees every request before the assets do.
import { handleChat } from '../chat/src/chat.js';

export { ChatRoom } from '../chat/src/chat.js';   // the chat's Durable Object (binding CHAT_ROOM)

// the language the browser prefers among ours (by q, then header order), from e.g. "it-IT,it;q=0.9,en;q=0.8"
const preferred = header => (header ?? '').replace(/\s/g, '').split(',')
    .map(part => { const [tag, q] = part.split(';q='); return { lang: tag.split('-')[0].toLowerCase(), q: q === undefined ? 1 : +q }; })
    .filter(({ lang, q }) => q > 0 && (lang === 'en' || lang === 'it'))
    .sort((a, b) => b.q - a.q)[0]?.lang;

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        // apex -> www, as Vercel's domain redirect did
        if (url.hostname === 'alessiogiacobbe.dev') {
            url.protocol = 'https:';
            url.hostname = 'www.alessiogiacobbe.dev';
            return Response.redirect(url, 308);
        }

        // the visitors' chat (chat/README.md): a WebSocket to one room, and the admin's deletes
        if (url.pathname === '/api/chat') return handleChat(request, env);

        // a first visit to / (or /fireworks) from a browser that prefers Italian goes to /it (/it/fireworks); the language
        // switch's cookie wins over the header
        if (url.pathname === '/' || url.pathname === '/fireworks') {
            const lang = request.headers.get('Cookie')?.match(/(?:^|;\s*)lang=(en|it)\b/)?.[1] ?? preferred(request.headers.get('Accept-Language'));
            if (lang === 'it') return new Response(null, { status: 307, headers: { Location: `/it${url.pathname === '/' ? '' : url.pathname}${url.search}` } });
        }

        const response = await env.ASSETS.fetch(request);
        // Vite's hashed output never changes
        if (!url.pathname.startsWith('/assets/')) return response;
        const cached = new Response(response.body, response);
        cached.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return cached;
    },
};
