// A cartridge dropped on a Game Boy plays through binjgb (github.com/binji/binjgb, MIT: LICENSE here; binjgb.js and
// .wasm from its docs/ at 666cb0c8cd52, the .js with `export default Binjgb;` added). Loaded only then (GameBoyScreen
// imports this), never with the page. No ROM or boot ROM comes with it: the game is the visitor's own file.
// play(rom, canvas) runs it into a 160x144 canvas, by elapsed time (the page's own tick drops to 30 a second at rest);
// press(button, down) for 'A', 'B', 'Start', 'Select', 'Up', 'Down', 'Left', 'Right'; pause, resume, mute, level (0..1), stop.
// A cartridge's battery-backed RAM (its saves) is kept in localStorage, `gb-save:<global checksum>:<title>`: read back
// as it starts, written a second after the game changes it, and as it pauses or stops
import Binjgb from './binjgb.js';
import wasmUrl from './binjgb.wasm?url';

const CPU_HZ = 4194304;
const AUDIO_FRAMES = 4096;
const NEW_FRAME = 1, AUDIO_FULL = 2, UNTIL_TICKS = 4;
const BUTTON = { A: 'A', B: 'B', Start: 'start', Select: 'select', Up: 'up', Down: 'down', Left: 'left', Right: 'right' };

export async function play(rom, canvas) {
    const g = canvas.getContext('2d');   // first: without a canvas, nothing's made
    // suspended until the page has had a gesture (a dropped file isn't one): the first click, tap or key anywhere starts it
    const audio = new AudioContext();
    const gain = audio.createGain();
    gain.connect(audio.destination);
    // a fresh instance per cartridge: a second ROM loaded into one can crash it
    const m = await Binjgb({ locateFile: () => wasmUrl, print() {}, printErr() {} }).catch(err => { audio.close(); throw err; });
    const bytes = new Uint8Array(rom);
    const size = (bytes.byteLength + 0x7fff) & ~0x7fff;
    const romPtr = m._malloc(size);
    if (romPtr) m.HEAPU8.fill(0, romPtr, romPtr + size).set(bytes, romPtr);
    const e = romPtr && m._emulator_new_simple(romPtr, size, audio.sampleRate, AUDIO_FRAMES, 2);   // 2: the Color's colour curve
    if (!e) { if (romPtr) m._free(romPtr); audio.close(); throw new Error('Not a Game Boy ROM'); }
    // its saves: the cartridge's RAM (none on most), the visitor's from last time if they fit
    const head = bytes.subarray(0x134, 0x150), key = `gb-save:${((head[26] << 8) | head[27]).toString(16).padStart(4, '0')}:${String.fromCharCode(...head.subarray(0, 16)).replace(/[^\x20-\x7e]/g, '').trim()}`;
    const ram = m._ext_ram_file_data_new(e), ramSize = m._get_file_data_size(ram);
    try {
        const saved = ramSize && localStorage.getItem(key);
        const back = saved && Uint8Array.from(atob(saved), c => c.charCodeAt(0));
        if (back?.length === ramSize) { m.HEAPU8.set(back, m._get_file_data_ptr(ram)); m._emulator_read_ext_ram(e, ram); }
    } catch { /* no storage, or not a save of this game */ }
    const save = () => {
        if (!ramSize) return;
        m._emulator_write_ext_ram(e, ram);
        const data = m.HEAPU8.subarray(m._get_file_data_ptr(ram), m._get_file_data_ptr(ram) + ramSize);
        let text = '';
        for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
        try { localStorage.setItem(key, btoa(text)); } catch { /* full or blocked: this visit only */ }
    };
    let dirty = 0;
    const joy = m._joypad_new();
    m._emulator_set_default_joypad_callback(e, joy);   // without it set_joyp_* does nothing
    // the heap can't grow in this build, so these views stay valid
    const fb = new Uint8Array(m.HEAPU8.buffer, m._get_frame_buffer_ptr(e), m._get_frame_buffer_size(e));
    const sound = new Uint8Array(m.HEAPU8.buffer, m._get_audio_buffer_ptr(e), m._get_audio_buffer_capacity(e));
    const img = g.createImageData(160, 144);
    let raf = 0, last = 0, leftover = 0, at = 0, stopped = false;
    const wake = () => !stopped && raf && audio.resume();
    const GESTURES = ['pointerdown', 'keydown', 'touchend'];
    for (const type of GESTURES) addEventListener(type, wake, { capture: true, passive: true });

    const queue = () => {
        if (audio.state !== 'running') return;
        const now = audio.currentTime;
        if (at < now) at = now + 0.1;
        const buf = audio.createBuffer(2, AUDIO_FRAMES, audio.sampleRate);
        const l = buf.getChannelData(0), r = buf.getChannelData(1);
        for (let i = 0; i < AUDIO_FRAMES; i++) { l[i] = sound[2 * i] / 255; r[i] = sound[2 * i + 1] / 255; }
        const src = audio.createBufferSource();
        src.buffer = buf;
        src.connect(gain);
        src.start(at);
        at += AUDIO_FRAMES / audio.sampleRate;
    };

    const tick = now => {
        raf = requestAnimationFrame(tick);
        const dt = Math.min((now - (last || now)) / 1000, 5 / 60);   // by elapsed time: the right speed at 30, 60 or 120 Hz
        last = now;
        const until = m._emulator_get_ticks_f64(e) + dt * CPU_HZ - leftover;
        let drawn = false;
        for (;;) {
            const ev = m._emulator_run_until_f64(e, until);
            if (ev & NEW_FRAME) drawn = true;
            if (ev & AUDIO_FULL) queue();
            if (ev & UNTIL_TICKS) break;
        }
        leftover = m._emulator_get_ticks_f64(e) - until;
        if (drawn) { img.data.set(fb); g.putImageData(img, 0, 0); }
        // a save written: kept a second later (a game writes its RAM in bursts), at most once a second
        if (ramSize && m._emulator_was_ext_ram_updated(e) && !dirty) dirty = now;
        if (dirty && now - dirty > 1000) { dirty = 0; save(); }
    };

    const resume = () => {
        if (stopped) return;
        audio.resume();
        if (!raf) { last = 0; raf = requestAnimationFrame(tick); }
    };
    resume();

    return {
        press(button, down) { if (stopped) return; audio.resume(); m['_set_joyp_' + BUTTON[button]](e, down); },
        pause() { cancelAnimationFrame(raf); raf = 0; if (!stopped) { audio.suspend(); save(); } },
        resume,
        mute(muted) { gain.gain.value = muted ? 0 : 1; },
        level(v) { gain.gain.value = v; },
        stop() {
            if (stopped) return;
            stopped = true;
            for (const type of GESTURES) removeEventListener(type, wake, { capture: true });
            cancelAnimationFrame(raf); raf = 0;
            audio.close();
            save();
            m._file_data_delete(ram); m._emulator_delete(e); m._joypad_delete(joy); m._free(romPtr);
            // the instance (and its 16 MB heap) goes with the last reference to this object
        },
    };
}

// a look at a game before it goes in, for its cartridge's label (a ROM has no icon): its busiest frame in the first
// eight seconds (a title screen, near enough), run on an instance of its own with no sound and no saves. A 160x144
// canvas, or null
export async function peek(rom) {
    const m = await Binjgb({ locateFile: () => wasmUrl, print() {}, printErr() {} });
    const bytes = new Uint8Array(rom), size = (bytes.byteLength + 0x7fff) & ~0x7fff;
    const romPtr = m._malloc(size);
    if (!romPtr) return null;
    m.HEAPU8.fill(0, romPtr, romPtr + size).set(bytes, romPtr);
    const e = m._emulator_new_simple(romPtr, size, 44100, AUDIO_FRAMES, 2);
    if (!e) { m._free(romPtr); return null; }
    const joy = m._joypad_new();
    m._emulator_set_default_joypad_callback(e, joy);
    const fb = new Uint8Array(m.HEAPU8.buffer, m._get_frame_buffer_ptr(e), m._get_frame_buffer_size(e));
    let best = null, most = -1;
    for (let at = 0.5; at <= 8; at += 0.5) {
        while (!(m._emulator_run_until_f64(e, at * CPU_HZ) & UNTIL_TICKS));
        // busy: pixels off the most common colour, more so in more colours
        const frame = fb.slice(), px = new Uint32Array(frame.buffer), counts = new Map();
        for (const p of px) counts.set(p, (counts.get(p) ?? 0) + 1);
        const score = (px.length - Math.max(...counts.values())) * Math.min(counts.size, 8);
        if (score >= most) { most = score; best = frame; }
        await new Promise(r => setTimeout(r));   // a breath for the page between samples
    }
    m._emulator_delete(e); m._joypad_delete(joy); m._free(romPtr);
    const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 144 });
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(best.buffer), 160, 144), 0, 0);
    return canvas;
}
