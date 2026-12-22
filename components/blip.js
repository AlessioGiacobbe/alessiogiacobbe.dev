// The Game Boy menu's blips: short notes on a pulse wave of a quarter duty, as its sound channels play them, with a
// quick envelope (and a slide down for back). Little tones of our own, not the console's or any game's
let audio = null, pulse = null;

// each kind's notes: [start, length (seconds), frequency, the frequency it slides to (Hz)]
const NOTES = {
    move: [[0, 0.03, 1760]],                          // a very short high tick
    select: [[0, 0.045, 988], [0.05, 0.07, 1319]],    // two quick notes, going up
    back: [[0, 0.09, 784, 392]],                      // one note, falling
    toggle: [[0, 0.05, 1047]],                        // a mid blip
    shutter: [[0, 0.025, 2637, 330], [0.06, 0.04, 1760, 165]],    // the camera's: a click, and its return
    print: [[0, 0.03, 110, 92], [0.035, 0.025, 82, 74]],          // the printer, a few lines of paper: a low buzz
};

// a pulse wave of duty d, from its harmonics
const wave = d => {
    const real = new Float32Array(32), imag = new Float32Array(32);
    for (let k = 1; k < 32; k++) {
        real[k] = Math.sin(2 * Math.PI * k * d) / k;
        imag[k] = (1 - Math.cos(2 * Math.PI * k * d)) / k;
    }
    return audio.createPeriodicWave(real, imag);
};

// `level` 0..1: at 0 nothing, not even the audio context (made on the first blip, always after a press, then kept)
export function blip(kind, level) {
    if (!(level > 0)) return;
    if (!audio) { audio = new AudioContext(); pulse = wave(0.25); }
    audio.resume();
    const now = audio.currentTime;
    for (const [at, length, from, to = from] of NOTES[kind]) {
        const osc = audio.createOscillator(), gain = audio.createGain(), t = now + at;
        osc.setPeriodicWave(pulse);
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + length);
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.15 * level, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
        osc.connect(gain).connect(audio.destination);
        osc.start(t);
        osc.stop(t + length);
    }
}
