import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
    // the components are .js files with JSX in them
    esbuild: { include: /\.js$/, exclude: /node_modules/, loader: 'jsx' },
    optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
    // three.js (~690 kB) is its own chunk, loaded lazily by Handheld
    build: { chunkSizeWarningLimit: 700 },
    // in dev the chat's Worker runs on its own (cd chat && npm run dev)
    server: { proxy: { '/api/chat': { target: 'ws://localhost:8788', ws: true } } },
    plugins: [preact({
        // react and react-dom resolve to preact/compat; the page is prerendered per locale into dist/index.html and dist/it/index.html,
        // and again with the fireworks open (dist/fireworks/, dist/it/fireworks/)
        prerender: { enabled: true, renderTarget: '#app', additionalPrerenderRoutes: ['/it', '/fireworks', '/it/fireworks'], previewMiddlewareEnabled: true },
    })],
});
