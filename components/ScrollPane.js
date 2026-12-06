import { useCallback, useEffect, useRef, useState } from 'react';
import { FiChevronUp, FiChevronDown } from 'react-icons/fi';

// a screen's scrolling area with a handheld-style scroll bar on the right: arrows, and a thumb to drag.
// While there's more below, the down arrow bounces a few times. Wheel and keyboard scroll the pane as usual, a finger by swipe().
export default function ScrollPane({ children }) {
    const pane = useRef(null);
    const [bar, setBar] = useState(null);

    const measure = useCallback(() => {
        const { scrollTop, scrollHeight, clientHeight } = pane.current;
        const room = scrollHeight - clientHeight;
        // the thumb at least an eighth of the track, so it stays big enough to drag
        setBar(room > 1 ? { size: Math.max(0.125, clientHeight / scrollHeight), at: Math.min(1, Math.max(0, scrollTop / room)), more: scrollTop < room - 2 } : null);
    }, []);

    useEffect(() => {
        const observer = new ResizeObserver(measure);
        observer.observe(pane.current);
        for (const child of pane.current.children) observer.observe(child);
        return () => observer.disconnect();
    }, [measure]);

    const by = dy => pane.current.scrollBy({ top: dy, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

    // drag the thumb: the pointer's travel along the track maps to the pane's whole scroll range
    const drag = e => {
        e.preventDefault();
        e.stopPropagation();
        const thumb = e.currentTarget;
        const travel = thumb.parentNode.getBoundingClientRect().height - thumb.getBoundingClientRect().height;
        const { scrollTop, scrollHeight, clientHeight } = pane.current;
        const startY = e.clientY, k = (scrollHeight - clientHeight) / Math.max(1, travel);
        thumb.setPointerCapture(e.pointerId);
        const move = ev => { pane.current.scrollTop = scrollTop + (ev.clientY - startY) * k; };
        const stop = () => { thumb.removeEventListener('pointermove', move); thumb.removeEventListener('pointerup', stop); thumb.removeEventListener('pointercancel', stop); };
        thumb.addEventListener('pointermove', move);
        thumb.addEventListener('pointerup', stop);
        thumb.addEventListener('pointercancel', stop);
    };
    // a finger scrolls the pane here, not natively (touch-action: none): on iOS a native scroller in the 3D-turned, zoomed
    // screen bounced past its ends (the thumb ran off the track) and left parts of the list blank while it flung. The
    // finger's travel on screen maps to the pane's own pixels; let go, it coasts and slows
    const coast = useRef(0);
    useEffect(() => () => cancelAnimationFrame(coast.current), []);
    const swipe = e => {
        if (e.pointerType !== 'touch') return;
        cancelAnimationFrame(coast.current);
        const el = e.currentTarget, k = el.clientHeight / Math.max(1, el.getBoundingClientRect().height);
        let y = e.clientY, t = e.timeStamp, v = 0;
        const move = ev => {
            const dy = (ev.clientY - y) * k;
            el.scrollTop -= dy;
            v = 0.8 * (-dy / Math.max(1, ev.timeStamp - t)) + 0.2 * v;     // px per ms, smoothed
            y = ev.clientY;
            t = ev.timeStamp;
        };
        const stop = ev => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', stop);
            el.removeEventListener('pointercancel', stop);
            if (ev.type === 'pointercancel' || ev.timeStamp - t > 80) return;     // held still before letting go
            let last = performance.now();
            const step = now => {
                v *= 0.95 ** ((now - last) / 16);
                el.scrollTop += v * (now - last);
                last = now;
                if (Math.abs(v) > 0.02) coast.current = requestAnimationFrame(step);
            };
            coast.current = requestAnimationFrame(step);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', stop);
        el.addEventListener('pointercancel', stop);
    };
    // a tap on the track pages towards it
    const page = e => {
        const thumb = e.currentTarget.firstElementChild.getBoundingClientRect();
        by((e.clientY < thumb.top ? -0.9 : 0.9) * pane.current.clientHeight);
    };

    return (
        <div className="flex min-h-0 flex-1">
            <div ref={pane} onScroll={measure} onPointerDown={swipe} className="screen-scroll min-h-0 flex-1 overflow-y-auto overscroll-none">{children}</div>
            {bar && (
                <div aria-hidden="true" className="ds-scroll">
                    <button type="button" tabIndex={-1} onClick={() => by(-60)} className="ds-scroll-btn"><FiChevronUp size={11} strokeWidth={3.5} /></button>
                    <div className="ds-track" onPointerDown={page}>
                        {/* plain percentages: iOS Safari got a calc() of % and px wrong in the zoomed screen (the thumb
                            stopped short of the end) */}
                        <span className="ds-thumb" onPointerDown={drag}
                            style={{ height: `${bar.size * 100}%`, top: `${(1 - bar.size) * bar.at * 100}%` }} />
                    </div>
                    <button type="button" tabIndex={-1} onClick={() => by(60)} className={`ds-scroll-btn ${bar.more ? 'nudge' : ''}`}><FiChevronDown size={11} strokeWidth={3.5} /></button>
                </div>
            )}
        </div>
    );
}
