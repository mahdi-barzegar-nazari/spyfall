/**
 * The pause button on the timer screen: the PAUSE_TIMER and RESUME_TIMER actions (app/actions.js) on top of
 * game/timer.js. Time only moves when a test ticks the manual clock (see helpers/fakeEnv.mjs).
 */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { RULES, TIMER_PAUSES_PER_ROUND, defaultSetupSettings, getPausesPerRound } from '../../js/core/config.js';
import { gameState, hostSecretState } from '../../js/core/state.js';
import { installFakeEnv } from './helpers/fakeEnv.mjs';
import { makePlayers, useGameHarness } from './helpers/harness.mjs';

const env = installFakeEnv();
const { isTimerLoopActive, startTimer, stopTimerLoop } = await import('../../js/game/timer.js');
const { handleAction } = await import('../../js/app/actions.js');
const { renderUI } = await import('../../js/ui/render.js');
const { t } = await import('../../js/i18n/index.js');
const { playTone, stopAudioKeepAlive } = await import('../../js/platform/audio.js');
await playTone(1, 0.01);
const harness = useGameHarness(env, {
    setup: () => {
        env.el('timer-text');
    },
    teardown: () => {
        stopTimerLoop();
        stopAudioKeepAlive();
    }
});
after(() => env.uninstall());

const remaining = () => gameState.timer.pausedSec;
const seconds = (n) => env.clock.tick(n * 1000);
const pause = () => handleAction({ type: 'PAUSE_TIMER' });
const resume = () => handleAction({ type: 'RESUME_TIMER' });

/** A match on the timer screen with a 2 minute countdown that has run for 10 seconds. */
function discussion() {
    gameState.players = makePlayers(4);
    gameState.settings.timerMin = 2;
    gameState.settings.voteLimitEnabled = false;
    startTimer();
    seconds(10);
}

describe('PAUSE_TIMER', () => {
    it('stops the countdown, keeps the seconds, and sounds no siren (a soft pause sound only)', () => {
        discussion();
        assert.equal(remaining(), 110);
        pause();
        assert.equal(gameState.timer.running, false);
        assert.equal(gameState.timer.manualPause, true);
        assert.equal(isTimerLoopActive(), false);
        assert.equal(env.logs.sirens(), 0);
        seconds(60);
        assert.equal(remaining(), 110);
        assert.equal(gameState.phase, 'timer');
    });

    it('redraws and saves the screen, so a reload shows the pause', () => {
        discussion();
        const before = harness.renders.length;
        pause();
        assert.equal(harness.renders.length, before + 1);
        const saved = JSON.parse(env.storage.get('spy_full_state_master'));
        assert.equal(saved.state.timer.manualPause, true);
        assert.equal(saved.state.timer.pausedSec, 110);
    });

    it('counts every pause of the round, and refuses one more than the limit', () => {
        discussion();
        for (let n = 1; n <= TIMER_PAUSES_PER_ROUND; n++) {
            pause();
            assert.equal(gameState.timer.pausesUsed, n);
            resume();
            assert.equal(gameState.timer.running, true);
        }
        pause();
        assert.equal(gameState.timer.running, true);
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(gameState.timer.pausesUsed, TIMER_PAUSES_PER_ROUND);
        seconds(1);
        assert.equal(remaining(), 109);
    });

    it('does nothing when the countdown is not running, or the screen is not the timer', () => {
        discussion();
        pause();
        const used = gameState.timer.pausesUsed;
        pause();
        assert.equal(gameState.timer.pausesUsed, used);

        gameState.timer.running = true;
        gameState.phase = 'vote';
        gameState.timer.manualPause = false;
        pause();
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(gameState.timer.pausesUsed, used);
    });

    it('a match saved before this button existed has no counter and still pauses', () => {
        discussion();
        delete gameState.timer.pausesUsed;
        delete gameState.timer.manualPause;
        pause();
        assert.equal(gameState.timer.manualPause, true);
        assert.equal(gameState.timer.pausesUsed, 1);
    });
});

describe('RESUME_TIMER', () => {
    it('continues from the same second, with the loop armed again', () => {
        discussion();
        pause();
        seconds(30);
        resume();
        assert.equal(gameState.timer.running, true);
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(isTimerLoopActive(), true);
        assert.equal(remaining(), 110);
        seconds(1);
        assert.equal(remaining(), 109);
    });

    it('does nothing when the countdown was not paused by hand', () => {
        discussion();
        const before = harness.renders.length;
        resume();
        assert.equal(gameState.timer.running, true);
        assert.equal(harness.renders.length, before);
    });
});

describe('the alarm while the countdown is paused by hand', () => {
    it('stays locked until the countdown runs again', () => {
        discussion();
        pause();
        handleAction({ type: 'REQUEST_VOTE' });
        assert.equal(gameState.phase, 'timer');
        assert.equal(gameState.timer.reason, 'emergency');
        assert.deepEqual(hostSecretState.votesCast, {});
        resume();
        handleAction({ type: 'REQUEST_VOTE' });
        assert.equal(gameState.phase, 'vote');
    });
});

describe('a new countdown', () => {
    it('forgets an earlier pause and starts the count of pauses again', () => {
        discussion();
        pause();
        gameState.phase = 'reveal';
        startTimer();
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(gameState.timer.pausesUsed, 0);
        assert.equal(gameState.timer.running, true);
    });
});

describe('getPausesPerRound: the limit of a match', () => {
    it('is 2 by default, the number the pause button always had', () => {
        assert.equal(TIMER_PAUSES_PER_ROUND, 2);
        assert.equal(defaultSetupSettings().pausesPerRound, 2);
        assert.equal(getPausesPerRound(gameState.settings), 2);
    });

    it('is the setting, for every whole number from 0 to 5', () => {
        assert.deepEqual(RULES.timerPauses, { min: 0, max: 5 });
        for (let n = RULES.timerPauses.min; n <= RULES.timerPauses.max; n++) assert.equal(getPausesPerRound({ pausesPerRound: n }), n);
    });

    it('is the default when the field is missing (a match saved before the setting) or is not a whole number in range', () => {
        for (const settings of [undefined, null, {}, { pausesPerRound: undefined }, { pausesPerRound: null }, { pausesPerRound: '3' }, { pausesPerRound: 2.5 },
            { pausesPerRound: -1 }, { pausesPerRound: 6 }, { pausesPerRound: Infinity }, { pausesPerRound: Number.NaN }, { pausesPerRound: true }, { pausesPerRound: [3] }]) {
            assert.equal(getPausesPerRound(settings), TIMER_PAUSES_PER_ROUND, JSON.stringify(settings));
        }
    });
});

describe('PAUSE_TIMER with the pause limit of the setup', () => {
    for (const limit of [1, 3, 5]) {
        it(`allows exactly ${limit} pause${limit === 1 ? '' : 's'} in a round`, () => {
            gameState.settings.pausesPerRound = limit;
            discussion();
            for (let n = 1; n <= limit; n++) {
                pause();
                assert.equal(gameState.timer.manualPause, true, `pause ${n}`);
                assert.equal(gameState.timer.pausesUsed, n);
                resume();
            }
            pause();
            assert.equal(gameState.timer.manualPause, false, 'one more is refused');
            assert.equal(gameState.timer.running, true);
            assert.equal(gameState.timer.pausesUsed, limit);
        });
    }

    it('0 pauses: the first pause is refused and the countdown keeps running', () => {
        gameState.settings.pausesPerRound = 0;
        discussion();
        pause();
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(gameState.timer.running, true);
        assert.equal(gameState.timer.pausesUsed, 0);
        seconds(1);
        assert.equal(remaining(), 109);
    });

    it('a match saved before the setting existed has no field and keeps its 2 pauses', () => {
        delete gameState.settings.pausesPerRound;
        discussion();
        for (let n = 1; n <= 2; n++) {
            pause();
            assert.equal(gameState.timer.manualPause, true);
            resume();
        }
        pause();
        assert.equal(gameState.timer.manualPause, false);
        assert.equal(gameState.timer.pausesUsed, 2);
    });

    it('a damaged value cannot give a round more pauses than the limit of 2', () => {
        gameState.settings.pausesPerRound = 999;
        discussion();
        for (let n = 0; n < 5; n++) {
            pause();
            if (gameState.timer.manualPause) resume();
        }
        assert.equal(gameState.timer.pausesUsed, 2);
    });
});

describe('the pause button on the timer screen follows the limit', () => {
    /** Fake the elements the timer screen draws into, with the one thing `render.js` asks of them: classList.toggle. */
    function timerScreen() {
        for (const id of ['oneword-banner', 'director-box', 'btn-emergency-vote', 'btn-pause-timer', 'timer-paused-note', 'timer-text', 'votes-remaining-badge']) {
            const el = env.el(id);
            el.classList.toggle = (cls, on) => (on ? el.classes.add(cls) : el.classes.delete(cls));
        }
        return env.el('btn-pause-timer');
    }

    it('counts down from the limit and shows the setting, not a fixed 2', () => {
        const button = timerScreen();
        gameState.settings.pausesPerRound = 4;
        discussion();
        renderUI();
        assert.equal(button.textContent, t('timer.pause', { left: 4 }));
        assert.equal(button.disabled, false);
        assert.equal(button.classes.has('hidden'), false);
        pause();
        resume();
        renderUI();
        assert.equal(button.textContent, t('timer.pause', { left: 3 }));
    });

    it('says "none left" and is disabled once the limit is used up', () => {
        const button = timerScreen();
        gameState.settings.pausesPerRound = 1;
        discussion();
        pause();
        resume();
        renderUI();
        assert.equal(button.textContent, t('timer.pause.none'));
        assert.equal(button.disabled, true);
        assert.equal(button.classes.has('hidden'), false, 'still there: the limit is 1, not 0');
    });

    it('is not there at all with 0 pauses, and comes back for a match that allows some', () => {
        const button = timerScreen();
        gameState.settings.pausesPerRound = 0;
        discussion();
        renderUI();
        assert.equal(button.classes.has('hidden'), true);
        gameState.settings.pausesPerRound = 2;
        renderUI();
        assert.equal(button.classes.has('hidden'), false);
        assert.equal(button.textContent, t('timer.pause', { left: 2 }));
    });

    it('a match saved before the setting existed shows the old 2', () => {
        const button = timerScreen();
        delete gameState.settings.pausesPerRound;
        discussion();
        renderUI();
        assert.equal(button.textContent, t('timer.pause', { left: 2 }));
        assert.equal(button.classes.has('hidden'), false);
    });
});
