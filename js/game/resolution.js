/**
 * Resolving a vote: elimination, scoring, spy guess, round result, detective inquiry.
 */

import { HIDDEN_TIEBREAK, SCORING, getDifficultyMultiplier, getSpyGuessPoints } from '../core/config.js';
import { commitState, setPhase } from '../core/phase.js';
import { gameState, hostSecretState } from '../core/state.js';
import { resumeTimer, stopTimerLoop } from './timer.js';
import { playEffect, playVictoryFanfare, stopAudioKeepAlive } from '../platform/audio.js';
import { isolate, t, tn } from '../i18n/index.js';
import { renderRoundResult } from '../ui/results.js';
import { showEliminationReveal } from '../ui/wheel.js';

export function processElimination(wagers) {
    let sus = gameState.players.find(p => p.id === gameState.vote.targetId);
    if (!sus) return;
    if (gameState.round.allSpies) {
        resolveAllSpiesRound(sus);
        return;
    }
    sus.isAlive = false;
    const wasSpy = sus.role === 'spy';
    const diffMultiplier = getDifficultyMultiplier(gameState.round.wordDifficulty);
    const priorEliminations = gameState.round.eliminationsSoFar || 0;
    gameState.round.eliminationsSoFar = priorEliminations + 1;

    if (wasSpy) {
        sus.stats.vs++;
        // How much of the discussion time was used up before this spy
        // was caught. Derived from the timer's own remaining-seconds
        // value (not wall-clock time) so it's immune to panic-button
        // pauses or the app being backgrounded mid-round.
        const elapsedSec = Math.max(0, (gameState.settings.timerMin * 60) - (gameState.timer.pausedSec || 0));
        sus.stats.totalCatchTimeSec = (sus.stats.totalCatchTimeSec || 0) + elapsedSec;
        // Spy evasion & survival: the more wrong eliminations that happened
        // before this spy was finally caught, the longer they evaded
        // detection — weighted up for harder rounds.
        sus.stats.hiddenTieBreakerScore = (sus.stats.hiddenTieBreakerScore || 0) +
            (HIDDEN_TIEBREAK.SPY_SURVIVAL_PER_ATTEMPT * priorEliminations * diffMultiplier);
        Object.entries(hostSecretState.votesCast).forEach(([voterId, votedTargetId]) => {
            if (votedTargetId === sus.id) {
                const voter = gameState.players.find(p => p.id === voterId);
                if (voter && voter.team === 'citizen') {
                    voter.stats.spiesCaught = (voter.stats.spiesCaught || 0) + 1;
                    // Citizen accuracy: reward the correct identification,
                    // weighted by how hard the round's word was.
                    voter.stats.hiddenTieBreakerScore = (voter.stats.hiddenTieBreakerScore || 0) +
                        (HIDDEN_TIEBREAK.CITIZEN_CORRECT_VOTE * diffMultiplier);
                }
            }
        });
    }

    wagers.forEach(b => {
        let v = gameState.players.find(p => p.id === b.pid);
        if (v && b.amt > 0) {
            v.score -= b.amt;
            gameState.round.pointsMap[v.id] -= b.amt;
            if (wasSpy) {
                let g = b.amt + (b.amt * SCORING.WAGER_PROFIT_MULTIPLIER);
                v.score += g; gameState.round.pointsMap[v.id] += g; v.stats.bw++;
                v.stats.wagerProfit = (v.stats.wagerProfit || 0) + (b.amt * SCORING.WAGER_PROFIT_MULTIPLIER);
            } else {
                v.stats.bl++;
                v.stats.wagerProfit = (v.stats.wagerProfit || 0) - b.amt;
            }
        }
    });

    let survivorNote = '';
    if (!wasSpy) {
        sus.stats.innocentVotesReceived = (sus.stats.innocentVotesReceived || 0) + 1;
        // Citizens who voted for this (innocent) player were wrong —
        // the natural complement of spiesCaught above.
        Object.entries(hostSecretState.votesCast).forEach(([voterId, votedTargetId]) => {
            if (votedTargetId === sus.id) {
                const voter = gameState.players.find(p => p.id === voterId);
                if (voter && voter.team === 'citizen') {
                    voter.stats.wrongVotes = (voter.stats.wrongVotes || 0) + 1;
                }
            }
        });
        let survivingSpies = gameState.players.filter(p => p.role === 'spy' && p.isAlive && !p.isSpectator);
        survivingSpies.forEach(s => {
            s.score += SCORING.SPY_SURVIVE_WRONG_VOTE;
            gameState.round.pointsMap[s.id] += SCORING.SPY_SURVIVE_WRONG_VOTE;
            s.stats.citizensEliminatedBeforeCaught = (s.stats.citizensEliminatedBeforeCaught || 0) + 1;
        });
        survivorNote = survivingSpies.length > 0
            ? tn('elim.note.wrongSurvive', SCORING.SPY_SURVIVE_WRONG_VOTE, { count: SCORING.SPY_SURVIVE_WRONG_VOTE })
            : t('elim.note.wrong');
    }

    commitState();

    // Saves from before this option existed have no `spyLastChance`: undefined counts as on.
    const lastChanceOn = gameState.settings.spyLastChance !== false;
    // The reveal says "now the spy guesses the word" by default; that is false when there is no guess.
    const revealNote = (wasSpy && !lastChanceOn) ? t('elim.note.noLastChance') : survivorNote;

    showEliminationReveal(sus, wasSpy, revealNote, () => {
        if (wasSpy) {
            if (lastChanceOn) {
                setPhase('guess');
            } else {
                finalizeRound(false);
            }
        } else if (gameState.settings.sudden) {
            finalizeRound(true, false, true);
        } else {
            finalizeRound(false);
        }
    });
}

/**
 * The end of an all-spies round (see `allSpies` in core/config.js). The vote runs like any other, and the name that
 * comes out of it is read out as a spy, which is true; then the screen says that everybody was one. Nobody scores
 * and no statistic changes: nobody was a citizen, so nobody can have caught a spy or been fooled, and the voted
 * player stays in the game (no one is removed, so the next round needs no repair). The wagers, the spy's last
 * guess and the "no spy left" check do not apply.
 */
function resolveAllSpiesRound(sus) {
    commitState();
    showEliminationReveal(sus, true, t('elim.note.allSpies'), () => {
        stopTimerLoop();
        stopAudioKeepAlive();
        gameState.round.result = { winner: 'all_spies', reason: 'everyone_spy' };
        renderRoundResult();
        setPhase('result');
        playVictoryFanfare();
    });
}

export function handleSpyGuessVerdict(verdict) {
    let sus = gameState.players.find(p => p.id === gameState.vote.targetId);
    hostSecretState.guessVerdict = verdict;

    if (verdict === 'correct') {
        if (sus) {
            const guessPoints = getSpyGuessPoints(gameState.round.wordDifficulty);
            sus.score += guessPoints;
            sus.stats.spyGuesses = (sus.stats.spyGuesses || 0) + 1;
            gameState.round.pointsMap[sus.id] = (gameState.round.pointsMap[sus.id] || 0) + guessPoints;
        }
        finalizeRound(true, true, false);
    } else {
        finalizeRound(false, false, false);
    }
}

function finalizeRound(forceSpyWin=false, spyGuessed=false, sudden=false) {
    let aS = gameState.players.filter(p => p.isAlive && !p.isSpectator && p.team === 'spy').length;
    let aC = gameState.players.filter(p => p.isAlive && !p.isSpectator && p.team === 'citizen').length;

    // A forced spy win (correct last-chance guess, sudden death) is decided before "no spy left"
    // is checked: the guessing spy has just been voted out, so in a one-spy game aS is already 0.
    if (forceSpyWin || (aS > 0 && aS >= aC)) {
        const diffMultiplier = getDifficultyMultiplier(gameState.round.wordDifficulty);
        // The spy who guessed the word was already paid the guess points; they don't get the
        // round-win points on top. They still count as a winner (stats.sw).
        const guesser = spyGuessed ? gameState.players.find(p => p.id === gameState.vote.targetId) : null;
        gameState.players.filter(p => p.team === 'spy' && !p.isSpectator).forEach(s => {
            if (!(guesser && s.id === guesser.id)) {
                s.score += SCORING.SPY_WIN_ROUND;
                gameState.round.pointsMap[s.id] += SCORING.SPY_WIN_ROUND;
            }
            s.stats.sw++;
            if (s.isAlive) {
                // Never caught for the entire round — maximum evasion bonus.
                s.stats.hiddenTieBreakerScore = (s.stats.hiddenTieBreakerScore || 0) +
                    (HIDDEN_TIEBREAK.SPY_FULL_ROUND_SURVIVAL * diffMultiplier);
            }
        });
        buildHostRoundResult('spy', spyGuessed, sudden);
    } else if (aS === 0) {
        gameState.players.filter(p => p.team === 'citizen' && !p.isSpectator).forEach(c => {
            c.score += SCORING.CITIZEN_WIN_ROUND;
            gameState.round.pointsMap[c.id] += SCORING.CITIZEN_WIN_ROUND;
            c.stats.cw++;
            if (c.role === 'fool' && c.isAlive) {
                c.stats.foolEscaped = (c.stats.foolEscaped || 0) + 1;
            }
        });
        buildHostRoundResult('citizen', false, false);
    } else {
        resumeTimer();
    }
}

function buildHostRoundResult(winner, g, s) {
    stopTimerLoop();
    stopAudioKeepAlive();
    const reason = g ? 'spy_guess' : (s ? 'sudden_death' : (winner === 'spy' ? 'citizens_exhausted' : 'spies_eliminated'));

    // The outcome is the one thing about the result screen that is not already in the state: it is kept in the
    // save so a restore can draw the same screen (`renderRoundResult` in ui/results.js reads it back).
    // `startNextRound` clears it. Nothing here is hidden at the table: the screen shows both values.
    gameState.round.result = { winner, reason };
    // Written now, before the phase switch, exactly as before; `renderUI` draws the same screen again from the
    // same data every time the result phase is rendered, and that is also what a restore does.
    renderRoundResult();
    setPhase('result');
    // Both outcomes are public on the result screen: the citizens' win has the fanfare, the spies' win a sly tune.
    if (winner === 'spy') playEffect('sneaky');
    else playVictoryFanfare();
}

export function handleDetectiveQueryInternal(targetId) {
    let tar = gameState.players.find(p => p.id === targetId);
    if (!tar || !tar.isAlive) return;
    hostSecretState.detectiveUsed = true;
    gameState.settings.detectiveUsed = true;
    // Both answers must look the same to anyone glancing at the screen: one short sentence, no emoji and no
    // colour, differing only in the role word. The stored string is what the role card shows again later.
    // The name is user text in either script, inside a plain-text sentence: isolate() keeps its own direction
    // (a Latin name with punctuation in the Persian sentence, a Persian name in the English one).
    const resText = t(tar.role === 'spy' ? 'role.detective.result.spy' : 'role.detective.result.citizen', { name: isolate(tar.name) });
    hostSecretState.detectiveInquiryResult = resText;

    // textContent, so a name containing HTML is shown as plain text.
    document.getElementById('detective-result-box').textContent = resText;
    const btnDet = document.getElementById('btn-detective-inquiry');
    if (btnDet) btnDet.disabled = true;
    const selDet = document.getElementById('detective-target-select');
    if (selDet) selDet.disabled = true;

    commitState();
}
