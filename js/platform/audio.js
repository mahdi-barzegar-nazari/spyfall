/**
 * Web Audio sound effects, vibration and the mute toggle.
 */

import { requestWakeLock } from './wakeLock.js';

const AudioCtxClass = window.AudioContext || window.webkitAudioContext;

let audioCtx = null;

let isMuted = false;

function renderSoundToggle() {
    const btn = document.getElementById('btn-sound-toggle');
    btn.textContent = isMuted ? '🔇' : '🔊';
    btn.setAttribute('aria-pressed', String(isMuted));
}

/** Restore the saved mute preference and unlock audio on the first user gesture. */
export function setupAudio() {
    try {
        isMuted = localStorage.getItem('spy_muted') === 'true';
    } catch(e){}
    renderSoundToggle();
    const unlockAudioEvents = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'];
    const unlockHandler = () => {
        initAudio();
        requestWakeLock();
        unlockAudioEvents.forEach(evt => document.removeEventListener(evt, unlockHandler));
    };
    unlockAudioEvents.forEach(evt => document.addEventListener(evt, unlockHandler, { passive: true }));
}

function initAudio() {
    if (!audioCtx && AudioCtxClass) audioCtx = new AudioCtxClass();
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(()=>{});
    }
}

export function vibrate(pat) {
    if (navigator.vibrate) navigator.vibrate(pat);
}

let silentKeepAliveNode = null;

export function keepAudioAlive() {
    if (!audioCtx || isMuted || silentKeepAliveNode) return;
    try {
        if (audioCtx.createConstantSource) {
            const src = audioCtx.createConstantSource();
            const gain = audioCtx.createGain();
            gain.gain.value = 0.0001;
            src.connect(gain);
            gain.connect(audioCtx.destination);
            src.start();
            silentKeepAliveNode = { src, gain };
        }
    } catch(e){}
}

export function stopAudioKeepAlive() {
    if (silentKeepAliveNode) {
        try {
            silentKeepAliveNode.src.stop();
            silentKeepAliveNode.src.disconnect();
        } catch(e){}
        silentKeepAliveNode = null;
    }
}

export async function playTone(freq, dur, type='sine') {
    if (isMuted) return;
    initAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
        try { await audioCtx.resume(); } catch(e) { return; }
    }
    try {
        const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
        osc.connect(g); g.connect(audioCtx.destination);
        osc.type = type; osc.frequency.value = freq;
        g.gain.setValueAtTime(0.12, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
        osc.start(); osc.stop(audioCtx.currentTime + dur);
    } catch(e) {}
}

export async function playSiren() {
    vibrate([200, 100, 200]);
    if (isMuted) return;
    initAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
        try { await audioCtx.resume(); } catch(e) { return; }
    }
    try {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.connect(g); g.connect(audioCtx.destination); o.type = 'sawtooth';
        o.frequency.setValueAtTime(450, audioCtx.currentTime);
        o.frequency.linearRampToValueAtTime(850, audioCtx.currentTime + 0.25);
        o.frequency.linearRampToValueAtTime(450, audioCtx.currentTime + 0.5);
        g.gain.setValueAtTime(0.1, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.55);
        o.start(); o.stop(audioCtx.currentTime + 0.55);
    } catch(e) {}
}

export function playVictoryFanfare() {
    vibrate([150, 100, 250]);
    if (isMuted) return;
    [523.25, 659.25, 783.99, 1046.50].forEach((f,i)=>setTimeout(()=>playTone(f, 0.25, 'triangle'), i*140));
}

export function playCardFlip() {
    vibrate(40);
    if (isMuted) return;
    playTone(400, 0.08, 'sine');
}

// ---- Sound effects --------------------------------------------------------------------------------------------
// Short note sequences made with the oscillator, like every other sound of the game: no audio files, so they work
// offline and cost no bytes. A note is { freq, to?, dur, at?, type?, gain? }: `freq` in Hz (glides to `to` when given),
// `dur` and `at` (seconds from the start of the effect) on the audio clock, which is what keeps a melody in time even
// when the page is busy. `vibrate` is the pattern that goes with the effect (it works when the sound is muted, as
// everywhere else). The waves are sine, triangle and square only: the sawtooth belongs to the siren.
//
// Every effect that can be heard while players hide something is the same whatever the secret is: the role card
// opens with the same sound for a spy and a citizen, and a vote makes the same sound for every suspect.
export const SOUND_EFFECTS = {
    // The role card opens and closes (the same for every role).
    open: { notes: [{ freq: 380, to: 560, dur: 0.09, type: 'sine' }] },
    close: { notes: [{ freq: 520, to: 340, dur: 0.09, type: 'sine' }] },
    // A vote was registered (the same for every suspect).
    vote: { notes: [{ freq: 700, dur: 0.1, type: 'triangle' }] },
    // The discussion countdown starts.
    go: { notes: [{ freq: 523.25, dur: 0.12, type: 'triangle' }, { freq: 783.99, dur: 0.22, at: 0.12, type: 'triangle' }] },
    // The countdown is paused by hand (falls) and goes on again (rises).
    pause: { notes: [{ freq: 660, dur: 0.1, type: 'triangle' }, { freq: 440, dur: 0.18, at: 0.11, type: 'triangle' }] },
    resume: { notes: [{ freq: 440, dur: 0.1, type: 'triangle' }, { freq: 660, dur: 0.18, at: 0.11, type: 'triangle' }] },
    // The setup was refused (a field is wrong): two low buzzes.
    error: { vibrate: [60, 40, 60], notes: [{ freq: 196, dur: 0.09, type: 'square', gain: 0.06 }, { freq: 196, dur: 0.09, at: 0.13, type: 'square', gain: 0.06 }] },
    // The scorecard image is being saved: a camera click.
    shutter: { notes: [{ freq: 1800, dur: 0.03, type: 'square', gain: 0.05 }, { freq: 900, dur: 0.06, at: 0.05, type: 'square', gain: 0.05 }] },
    // The eliminated player's role is shown: a spy was caught (rises) or an innocent was voted out (falls).
    caught: { notes: [{ freq: 392, dur: 0.1, type: 'triangle' }, { freq: 523.25, dur: 0.1, at: 0.1, type: 'triangle' }, { freq: 659.25, dur: 0.26, at: 0.2, type: 'triangle' }] },
    wrong: { notes: [{ freq: 330, dur: 0.14, type: 'triangle' }, { freq: 233, dur: 0.3, at: 0.15, type: 'triangle' }] },
    // The round ended with a win for the spies: a sly little tune (the citizens' win has the fanfare).
    sneaky: { vibrate: [150, 100, 250], notes: [{ freq: 392, dur: 0.14, type: 'triangle' }, { freq: 466.16, dur: 0.14, at: 0.16, type: 'triangle' }, { freq: 392, dur: 0.14, at: 0.32, type: 'triangle' }, { freq: 311.13, dur: 0.34, at: 0.48, type: 'triangle' }] },
    // One click of the tie-breaker wheel passing a slice (see ui/wheelTicks.js for when).
    tick: { notes: [{ freq: 1100, dur: 0.02, type: 'square', gain: 0.04 }] }
};

const EFFECT_GAIN = 0.1;

/** Set up one note on the audio clock. */
function scheduleNote(ctx, { freq, to, dur, at = 0, type = 'sine', gain = EFFECT_GAIN }) {
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.connect(g);
    g.connect(ctx.destination);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.linearRampToValueAtTime(to, start + dur);
    // A quick rise and a fall, so no note starts or ends with a click.
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.01, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.start(start);
    osc.stop(start + dur + 0.02);
}

/**
 * Play a sound effect of SOUND_EFFECTS (an unknown name does nothing). `offsets` are the moments, in seconds from
 * now, at which it starts (default: once, now); the wheel passes the moments of all its clicks in one call.
 */
export async function playEffect(name, offsets = [0]) {
    // Only the effects of the table (a name like "toString" is not one).
    if (!Object.prototype.hasOwnProperty.call(SOUND_EFFECTS, name)) return;
    const effect = SOUND_EFFECTS[name];
    if (effect.vibrate) vibrate(effect.vibrate);
    if (isMuted) return;
    initAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
        try { await audioCtx.resume(); } catch(e) { return; }
    }
    try {
        for (const offset of offsets) {
            for (const note of effect.notes) scheduleNote(audioCtx, { ...note, at: offset + (note.at || 0) });
        }
    } catch(e) {}
}

/** Flip the mute flag, persist it and give audible feedback when un-muting. */
export function toggleMute() {
    isMuted = !isMuted;
    try {
        localStorage.setItem('spy_muted', String(isMuted));
    } catch(e){}
    renderSoundToggle();
    if (!isMuted) playCardFlip();
}

/** Resume a context the browser suspended while the page was hidden. */
export function resumeAudioIfSuspended() {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(()=>{});
}
