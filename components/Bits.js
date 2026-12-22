// The Game Boy screen's pixel art (GameBoyScreen, and the chat's Game Boy layout): a bitmap is rows of '0'-'3' ('.' is
// clear), drawn as crisp rects, one per run of a colour. The colours are the palette's (.gb-lcd in globals.css): '0'
// the darkest, '1' the accent, '2' its light, '3' the lightest; an inverted strip swaps '0' and '3'
export default function Bits({ rows, scale = 1, className = '' }) {
    const rects = [];
    rows.forEach((row, y) => row.replace(/(.)\1*/g, (run, c, x) => {
        if (c !== '.') rects.push(<rect key={`${x},${y}`} x={x} y={y} width={run.length} height={1} className={`f${c}`} />);
        return run;
    }));
    return (
        <svg aria-hidden="true" viewBox={`0 0 ${rows[0].length} ${rows.length}`} width={rows[0].length * scale} height={rows.length * scale}
            shape-rendering="crispEdges" className={`gb-bits shrink-0 ${className}`}>{rects}</svg>
    );
}

// small glyphs, a line of text tall or less
export const GLYPHS = {
    back: ['...0', '..00', '.000', '0000', '.000', '..00', '...0'],
    next: ['0..', '00.', '000', '00.', '0..'],
    prev: ['..0', '.00', '000', '.00', '..0'],
    // the list's cursor: a gloved hand pointing at the row
    hand: ['....00000.', '.000333330', '0333333330', '033330000.', '03333330..', '0333330...', '.00000....'],
    code: ['...0..00...', '..0...0.0..', '.0...0...0.', '0....0....0', '.0...0...0.', '..0.0...0..', '...00..0...'],
    person: ['...000...', '..03330..', '..03330..', '...000...', '.0000000.', '033333330', '033333330', '000000000'],
    send: ['0...', '00..', '000.', '0000', '000.', '00..', '0...'],
    link: ['..000', '...00', '..0.0', '.0...', '0....'],
    eject: ['..0..', '.000.', '00000', '.....', '00000'],
    bullet: ['00', '00'],
    mail: ['00000000', '00333300', '03033030', '03300330', '03333330', '00000000'],
    doc: ['00000.', '033300', '031130', '033330', '031130', '033330', '000000'],
};
