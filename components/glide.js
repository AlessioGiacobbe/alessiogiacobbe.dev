// The move between the console and /fireworks: one progress that both scenes read every frame, so they move as one strip.
// 0: the console is in the window; 1: it has gone up out of it and the packs have come up from below (the table's cream
// fades in meanwhile). Going there it eases in and out; coming back it starts quickly. A change of mind goes on from where
// it is. Reduced motion: a short fade, nothing moves (the scenes check for themselves).
const inOut = t => (t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3);   // a soft in and out (a long way to go)
const out = t => 1 - (1 - t) ** 5;                                  // about --ease
let from = 0, to = 0, start = 0, time = 1, curve = out;

export const at = (now = performance.now()) => from + (to - from) * curve(Math.min(1, Math.max(0, (now - start) / time)));

export const go = (open, { motion = true, instant = false } = {}) => {
    const now = performance.now();
    from = instant ? +open : at(now);
    to = +open;
    start = now;
    time = Math.max(120, (motion ? (open ? 1100 : 650) : 200) * Math.abs(to - from));
    curve = motion && open ? inOut : out;
};
