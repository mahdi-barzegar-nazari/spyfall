/**
 * The sound effects (platform/audio.js: SOUND_EFFECTS and playEffect) and where the game plays them. Nothing is
 * heard here: the fake audio context of helpers/fakeEnv.mjs records the notes it is given (`env.logs.effects()`).
 * What is pinned: the table is well formed (short, quiet, no sawtooth: that wave is the siren's), an effect sets up
 * the right notes on the audio clock, mute silences it (the vibration stays, as for every other sound), and each
 * moment of the game plays its effect, with the same sound whatever the secret is.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, afterEach, describe, it } from 'node:test';
import { gameState, hostSecretState } from '../../js/core/state.js';
import { installFakeEnv } from './helpers/fakeEnv.mjs';
import { makePlayers, useGameHarness } from './helpers/harness.mjs';

const env = installFakeEnv();
const { SOUND_EFFECTS, playEffect, toggleMute, stopAudioKeepAlive } = await import('../../js/platform/audio.js');
const { handleAction } = await import('../../js/app/actions.js');
const { handleLocalVote } = await import('../../js/game/voting.js');
const { handleSpyGuessVerdict } = await import('../../js/game/resolution.js');
const { startTimer, stopTimerLoop } = await import('../../js/game/timer.js');
const { playTone } = await import('../../js/platform/audio.js');
await playTone(1, 0.01); // makes the audio context, as the first tap of a real player does
env.logs.oscillators.length = 0;

useGameHarness(env, {
    setup: () => {
        env.el('timer-text');
        env.el('btn-sound-toggle');
        env.logs.oscillators.length = 0;
        env.logs.vibrations.length = 0;
    },
    teardown: () => {
        stopTimerLoop();
        stopAudioKeepAlive();
    }
});
after(() => env.uninstall());

const freqs = () => env.logs.effects().map((n) => n.freq);

describe('the table of effects', () => {
    const names = Object.keys(SOUND_EFFECTS);

    it('has the effects the game plays', () => {
        assert.deepEqual(names.sort(), ['caught', 'close', 'error', 'go', 'open', 'pause', 'resume', 'shutter', 'sneaky', 'tick', 'vote', 'wrong']);
    });

    for (const name of Object.keys(SOUND_EFFECTS)) {
        it(`${name}: short, quiet, in audible range, and not a siren`, () => {
            const { notes, vibrate } = SOUND_EFFECTS[name];
            assert.ok(Array.isArray(notes) && notes.length > 0);
            let end = 0;
            for (const note of notes) {
                assert.ok(Number.isFinite(note.freq) && note.freq >= 100 && note.freq <= 4000, `${name}: ${note.freq} Hz`);
                if (note.to !== undefined) assert.ok(note.to >= 100 && note.to <= 4000);
                assert.ok(note.dur >= 0.01 && note.dur <= 0.5, `${name}: ${note.dur} s`);
                assert.ok((note.at || 0) >= 0);
                assert.ok(['sine', 'triangle', 'square'].includes(note.type), `${name}: ${note.type} (sawtooth is the siren's wave)`);
                assert.ok((note.gain ?? 0.1) > 0 && (note.gain ?? 0.1) <= 0.1, `${name}: gain ${note.gain}`);
                end = Math.max(end, (note.at || 0) + note.dur);
            }
            assert.ok(end <= 1, `${name} lasts ${end} s`);
            if (vibrate !== undefined) {
                const pattern = [].concat(vibrate);
                assert.ok(pattern.length > 0 && pattern.every((ms) => Number.isInteger(ms) && ms > 0 && ms <= 400), `${name}: ${pattern}`);
            }
        });
    }

    it('only the error and the spies-win tune vibrate (the same pattern the game always used for a result)', () => {
        assert.deepEqual(names.filter((name) => SOUND_EFFECTS[name].vibrate !== undefined).sort(), ['error', 'sneaky']);
        assert.deepEqual(SOUND_EFFECTS.sneaky.vibrate, [150, 100, 250]);
    });

    it('go and resume rise, pause falls, and a caught spy rises while a wrong vote falls', () => {
        const first = (name) => SOUND_EFFECTS[name].notes[0].freq;
        const last = (name) => SOUND_EFFECTS[name].notes.at(-1).freq;
        for (const name of ['go', 'resume', 'caught']) assert.ok(last(name) > first(name), `${name} rises`);
        for (const name of ['pause', 'wrong']) assert.ok(last(name) < first(name), `${name} falls`);
        assert.ok(SOUND_EFFECTS.open.notes[0].to > SOUND_EFFECTS.open.notes[0].freq, 'the card opens upward');
        assert.ok(SOUND_EFFECTS.close.notes[0].to < SOUND_EFFECTS.close.notes[0].freq, 'and closes downward');
    });
});

describe('playEffect', () => {
    it('sets up every note on the audio clock, in order, with its glide', async () => {
        await playEffect('go');
        assert.deepEqual(env.logs.effects(), [
            { freq: 523.25, to: null, at: 0, type: 'triangle' },
            { freq: 783.99, to: null, at: 0.12, type: 'triangle' }
        ]);
        env.logs.oscillators.length = 0;
        await playEffect('open');
        assert.deepEqual(env.logs.effects(), [{ freq: 380, to: 560, at: 0, type: 'sine' }]);
    });

    it('plays the effect at each of the given moments (the clicks of the wheel)', async () => {
        await playEffect('tick', [0.1, 0.25, 0.9]);
        assert.deepEqual(env.logs.effects().map((n) => n.at), [0.1, 0.25, 0.9]);
        assert.deepEqual(freqs(), [1100, 1100, 1100]);
    });

    it('adds the offset to the start of each note of a longer effect', async () => {
        await playEffect('pause', [1]);
        assert.deepEqual(env.logs.effects().map((n) => n.at), [1, 1.11]);
    });

    it('does nothing for a name that is not an effect, even one every object has', async () => {
        for (const name of ['nope', '', undefined, null, 'toString', 'constructor', '__proto__', 'hasOwnProperty']) await playEffect(name);
        assert.equal(env.logs.oscillators.length, 0);
        assert.deepEqual(env.logs.vibrations, []);
    });

    it('does not touch the plain tones or the siren: an effect is neither', async () => {
        await playEffect('vote');
        assert.equal(env.logs.sirens(), 0);
        assert.deepEqual(env.logs.tones(), []);
        assert.equal(env.logs.effects().length, 1);
    });

    it('vibrates with the effects that have a pattern, and with no other', async () => {
        await playEffect('error');
        assert.deepEqual(env.logs.vibrations, [[60, 40, 60]]);
        env.logs.vibrations.length = 0;
        await playEffect('go');
        assert.deepEqual(env.logs.vibrations, []);
    });
});

describe('mute', () => {
    afterEach(() => {
        if (env.storage.get('spy_muted') === 'true') toggleMute();
    });

    it('silences every effect, but a pattern still vibrates, as for the siren and the fanfare', async () => {
        toggleMute();
        assert.equal(env.storage.get('spy_muted'), 'true');
        env.logs.oscillators.length = 0;
        for (const name of Object.keys(SOUND_EFFECTS)) await playEffect(name);
        assert.equal(env.logs.oscillators.length, 0);
        assert.equal(env.logs.vibrations.length, 2, 'the error and the spies-win tune');
    });

    it('is lifted by the next toggle, and the effects play again', async () => {
        toggleMute();
        toggleMute();
        env.logs.oscillators.length = 0;
        await playEffect('vote');
        assert.equal(env.logs.effects().length, 1);
    });
});

describe('where the game plays them', () => {
    const ACTION_EFFECTS = (action) => {
        env.logs.oscillators.length = 0;
        handleAction(action);
        return freqs();
    };
    const notesOf = (name) => SOUND_EFFECTS[name].notes.map((n) => n.freq);

    it('the countdown starting plays "go", pausing and resuming by hand play "pause" and "resume"', () => {
        gameState.players = makePlayers(4);
        gameState.settings.timerMin = 2;
        gameState.phase = 'reveal';
        assert.deepEqual(ACTION_EFFECTS({ type: 'START_TIMER' }), notesOf('go'));
        assert.deepEqual(ACTION_EFFECTS({ type: 'PAUSE_TIMER' }), notesOf('pause'));
        assert.deepEqual(ACTION_EFFECTS({ type: 'RESUME_TIMER' }), notesOf('resume'));
    });

    it('a refused pause or resume makes no sound', () => {
        gameState.players = makePlayers(4);
        gameState.phase = 'timer';
        gameState.settings.timerMin = 2;
        startTimer();
        gameState.settings.pausesPerRound = 0;
        assert.deepEqual(ACTION_EFFECTS({ type: 'PAUSE_TIMER' }), [], 'no pause is allowed');
        assert.deepEqual(ACTION_EFFECTS({ type: 'RESUME_TIMER' }), [], 'nothing is paused');
    });

    it('a vote makes the same sound for every suspect, and none when the vote is refused', () => {
        gameState.players = makePlayers(4);
        gameState.phase = 'vote';
        hostSecretState.votesCast = {};
        const sounds = [];
        for (const target of ['p2', 'p3', 'p4']) {
            gameState.localVoteIndex = 0;
            env.logs.oscillators.length = 0;
            handleLocalVote(target);
            sounds.push(freqs());
        }
        assert.deepEqual(sounds, [notesOf('vote'), notesOf('vote'), notesOf('vote')]);
        gameState.localVoteIndex = 0;
        env.logs.oscillators.length = 0;
        env.el('toast-container');
        handleLocalVote(gameState.players[0].id);
        assert.deepEqual(freqs(), [], 'a vote for yourself is refused');
    });

    it('a round won by the spies plays the sly tune and vibrates; the fanfare is the citizens\'', () => {
        gameState.players = makePlayers(4).map((p, i) => ({ ...p, role: i === 0 ? 'spy' : 'citizen', team: i === 0 ? 'spy' : 'citizen' }));
        gameState.phase = 'guess';
        gameState.vote.targetId = gameState.players[0].id;
        env.logs.oscillators.length = 0;
        env.logs.vibrations.length = 0;
        handleSpyGuessVerdict('correct');
        assert.deepEqual(freqs(), notesOf('sneaky'));
        assert.deepEqual(env.logs.vibrations.at(-1), [150, 100, 250]);
    });

    it('the pieces that are hard to drive here are wired in the source: error, role card, image', () => {
        const actions = readFileSync(new URL('../../js/app/actions.js', import.meta.url), 'utf8');
        assert.match(actions, /validateAndSaveSettings\(\)\) \{\s*playEffect\('error'\);\s*return;/);
        assert.match(actions, /renderRoleModalContent\(session\.activeModalPlayerId\);\s*dispatch\(\{type: 'OPEN_MODAL', payload: 'role-modal'\}\);[^\n]*\n\s*(\/\/[^\n]*\n\s*)?playEffect\('open'\);/);
        assert.match(actions, /playEffect\('close'\);/);
        assert.match(actions, /case 'EXPORT_IMAGE':\s*playEffect\('shutter'\);\s*exportScorecardImage\(\);/);
        const wheel = readFileSync(new URL('../../js/ui/wheel.js', import.meta.url), 'utf8');
        assert.match(wheel, /playEffect\(wasSpy \? 'caught' : 'wrong'\)/);
        assert.match(wheel, /playEffect\('tick', wheelTickTimes\(finalDeg, segAngle\)\)/);
    });
});
