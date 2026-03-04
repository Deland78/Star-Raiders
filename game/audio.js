// ============================================================
// AUDIO — Synthesized retro sound effects via Web Audio API
// ============================================================

let ctx = null;
let masterGain = null;

function ensureContext() {
    if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        masterGain = ctx.createGain();
        masterGain.gain.value = 0.4;
        masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
}

function createOsc(type, freq, duration, gainVal = 0.3) {
    const c = ensureContext();
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainVal, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(c.currentTime);
    osc.stop(c.currentTime + duration);
}

function createNoise(duration, gainVal = 0.2) {
    const c = ensureContext();
    const bufferSize = c.sampleRate * duration;
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
    }
    const source = c.createBufferSource();
    source.buffer = buffer;
    const gain = c.createGain();
    gain.gain.setValueAtTime(gainVal, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
    source.connect(gain);
    gain.connect(masterGain);
    source.start(c.currentTime);
}

// --- Public sound effects ---

export function playTorpedoFire() {
    createOsc('square', 880, 0.08, 0.2);
    createOsc('square', 660, 0.12, 0.15);
}

export function playExplosion() {
    createNoise(0.4, 0.3);
    createOsc('sawtooth', 120, 0.3, 0.2);
    createOsc('sawtooth', 60, 0.5, 0.15);
}

export function playShieldHit() {
    createOsc('sine', 300, 0.15, 0.25);
    createOsc('sine', 200, 0.2, 0.15);
    createNoise(0.1, 0.1);
}

export function playPlayerHit() {
    createNoise(0.3, 0.35);
    createOsc('sawtooth', 80, 0.4, 0.25);
}

export function playPlayerDestroyed() {
    createNoise(0.8, 0.4);
    createOsc('sawtooth', 100, 0.6, 0.3);
    createOsc('sawtooth', 50, 1.0, 0.2);
}

export function playHyperwarpStart() {
    const c = ensureContext();
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(100, c.currentTime);
    osc.frequency.exponentialRampToValueAtTime(2000, c.currentTime + 2.0);
    gain.gain.setValueAtTime(0.15, c.currentTime);
    gain.gain.setValueAtTime(0.15, c.currentTime + 1.8);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 2.5);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(c.currentTime);
    osc.stop(c.currentTime + 2.5);
}

export function playHyperwarpEnd() {
    const c = ensureContext();
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1500, c.currentTime);
    osc.frequency.exponentialRampToValueAtTime(200, c.currentTime + 0.4);
    gain.gain.setValueAtTime(0.2, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(c.currentTime);
    osc.stop(c.currentTime + 0.5);
}

export function playWarning() {
    createOsc('square', 440, 0.15, 0.2);
    setTimeout(() => createOsc('square', 440, 0.15, 0.2), 200);
}

export function playTargetLock() {
    createOsc('sine', 1200, 0.06, 0.15);
    setTimeout(() => createOsc('sine', 1600, 0.06, 0.15), 80);
}

export function playDock() {
    createOsc('sine', 440, 0.2, 0.15);
    setTimeout(() => createOsc('sine', 550, 0.2, 0.15), 200);
    setTimeout(() => createOsc('sine', 660, 0.3, 0.15), 400);
}

export function playSectorClear() {
    createOsc('sine', 523, 0.15, 0.2);
    setTimeout(() => createOsc('sine', 659, 0.15, 0.2), 150);
    setTimeout(() => createOsc('sine', 784, 0.3, 0.2), 300);
}

// Engine hum — returns a stop function
let engineOsc = null;
let engineGain = null;

export function updateEngineHum(speedLevel) {
    if (speedLevel === 0) {
        stopEngineHum();
        return;
    }
    const c = ensureContext();
    if (!engineOsc) {
        engineOsc = c.createOscillator();
        engineGain = c.createGain();
        engineOsc.type = 'sawtooth';
        engineOsc.connect(engineGain);
        engineGain.connect(masterGain);
        engineGain.gain.value = 0;
        engineOsc.start();
    }
    const freq = 30 + speedLevel * 8;
    const vol = 0.02 + speedLevel * 0.01;
    engineOsc.frequency.setTargetAtTime(freq, c.currentTime, 0.1);
    engineGain.gain.setTargetAtTime(vol, c.currentTime, 0.1);
}

export function stopEngineHum() {
    if (engineGain) {
        engineGain.gain.setTargetAtTime(0, (ctx || {}).currentTime || 0, 0.1);
    }
}

let muted = false;
export function toggleMute() {
    ensureContext();
    muted = !muted;
    masterGain.gain.value = muted ? 0 : 0.4;
    return muted;
}

export function initAudio() {
    ensureContext();
}
