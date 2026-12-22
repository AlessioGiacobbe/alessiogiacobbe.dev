import { useEffect, useState } from 'react';
import Bits from './Bits';
import { blip } from './blip';
import { LINK } from './cable';

// The Game Boy's LCD while the link cable's plugged in (cable.js says how far along: `state`), over the menu or a game: it
// asks for the other plug, then the two consoles find each other and something goes along the cable, to the console of the
// colour `to`: what, nobody knows (`gb.link.send`: a loading screen's nonsense, SAYS lines of it, at random)
const CONSOLE = ['.0000000000000.', '022222222222220', '020000000000020', '020333333333020', '020333333333020', '020333333333020', '020333333333020', '020333333333020',
    '020000000000020', '022222222222220', '022022222221120', '020002222221120', '022022211222220', '022222211222220', '022222222222220', '022220022002220', '022222222222220', '022222222222200', '.000000000000..'];
const HAPPY = CONSOLE.map((row, y) => (y === 4 ? '020330333033020' : y === 6 ? '020330333033020' : y === 7 ? '020333000333020' : row));   // a face on its screen
const PACKET = ['00000000', '03333330', '03311330', '03311330', '03333330', '00000000'];
const SAYS = 4;
const BLIPS = { wait: 'toggle', hello: 'select', done: 'select', cut: 'back' };

export default function LinkScreen({ state, to, t, onStop, level }) {
    const [sent, setSent] = useState(0);   // sixteenths
    const [order] = useState(() => Array.from({ length: 64 }, (_, i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i));
    const name = { to: t(`colors.${to}`) }, lines = t('gb.link.send', name, { returnObjects: true });
    const says = order.filter(i => i < lines.length)[Math.min(SAYS - 1, Math.floor((sent * SAYS) / 16))];
    useEffect(() => { if (BLIPS[state]) blip(BLIPS[state], level); }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (state !== 'send') return setSent(state === 'done' ? 16 : 0);
        const start = performance.now(), id = setInterval(() => setSent(Math.min(16, Math.floor(((performance.now() - start) / LINK.send) * 17))), 100);
        return () => clearInterval(id);
    }, [state]);
    const alone = state === 'wait' || state === 'cut', art = state === 'done' ? HAPPY : CONSOLE;
    return (
        <div className="gb-link">
            <div className="gb-head"><h2 className="truncate">{t('gb.link.title')}</h2></div>
            <div aria-hidden="true" className="gb-link-pair">
                <Bits rows={art} scale={2} />
                <span className={`gb-wire ${alone ? 'is-cut' : ''}`}>{state === 'send' && <><Bits rows={PACKET} /><Bits rows={PACKET} /></>}</span>
                <Bits rows={art} scale={2} className={state === 'wait' ? 'gb-hop' : ''} />
            </div>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[5px] px-2 text-center">
                <p role="status">{state === 'send' ? `${lines[says]}…` : t(`gb.link.${state}`, name)}</p>
                {(state === 'send' || state === 'done') && (
                    <div role="progressbar" aria-label={t('gb.link.title')} aria-valuenow={Math.round(sent * 6.25)} className="gb-link-bar">
                        {Array.from({ length: 16 }, (_, i) => <span key={i} className={i < sent ? 'is-on' : ''} />)}
                    </div>
                )}
            </div>
            <div className="gb-foot"><button type="button" onClick={onStop} className="flex items-center gap-[3px]"><span aria-hidden="true" className="gb-key">B</span>{t('gb.link.stop')}</button></div>
            <div aria-hidden="true" className="gb-fade" />
        </div>
    );
}
