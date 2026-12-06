import { useCallback, useEffect, useRef, useState } from 'react';
import { FiChevronUp, FiChevronDown } from 'react-icons/fi';

// a screen's scrolling area with a handheld-style scroll bar on the right: arrows, and a thumb to drag.
// While there's more below, the down arrow bounces a few times. Wheel, touch and keyboard scroll the pane as usual.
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
    // a tap on the track pages towards it
    const page = e => {
        const thumb = e.currentTarget.firstElementChild.getBoundingClientRect();
        by((e.clientY < thumb.top ? -0.9 : 0.9) * pane.current.clientHeight);
    };

    return (
        <div className="flex min-h-0 flex-1">
            <div ref={pane} onScroll={measure} className="screen-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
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
