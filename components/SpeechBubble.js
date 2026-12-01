import { useEffect, useState } from 'react';

// typewriter dialogue: click finishes the line, then advances to the next one
export default function SpeechBubble({ lines, onTalking }) {
    const [line, setLine] = useState(0);
    const [shown, setShown] = useState(0);
    const text = lines[line] ?? '';
    const done = shown >= text.length;
    const more = line < lines.length - 1;

    useEffect(() => {
        if (done) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown(text.length);
        const id = setTimeout(() => setShown(s => s + 1), 26);
        return () => clearTimeout(id);
    }, [shown, done, text]);

    useEffect(() => onTalking(!done), [done, onTalking]);
    useEffect(() => () => onTalking(false), [onTalking]);   // taken off the screen mid-line (the chat): the head stops

    function advance() {
        if (!done) return setShown(text.length);
        if (more) { setLine(line + 1); setShown(0); }
    }

    return (
        <button type="button" onClick={advance} className="bubble">
            <span aria-hidden="true" className="absolute -top-2 left-2 rounded bg-[var(--ds-ink)] px-1.5 text-[10px] font-black leading-4 text-white">Alessio</span>
            <span className="grid">
                <span aria-hidden="true" className="invisible [grid-area:1/1]">{text}</span>
                <span aria-hidden="true" className="[grid-area:1/1]">{text.slice(0, shown)}</span>
            </span>
            <span className="visually-hidden" aria-live="polite">{text}</span>
            {done && more && <span aria-hidden="true" className="blink absolute bottom-1.5 right-2 h-0 w-0 border-x-[4px] border-t-[6px] border-x-transparent border-t-[var(--ds-ink)]" />}
        </button>
    );
}
