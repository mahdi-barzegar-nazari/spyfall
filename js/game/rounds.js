/**
 * Match and round setup: players, word selection, roles, quests, director turns.
 */

import {
    ALL_SPIES_FIRST_GAP_MAX, ALL_SPIES_FIRST_GAP_MIN, ALL_SPIES_GAP_MAX, ALL_SPIES_GAP_MIN, ALL_SPIES_MIN_PLAYERS,
    BUILT_IN_CATEGORIES, DIFFICULTY_LEVELS, normalizeDifficulties
} from '../core/config.js';
import { setPhase } from '../core/phase.js';
import { gameState, hostSecretState, session } from '../core/state.js';
import {
    displayHint, getCustomWords, getHiddenWordKeys, loadAllSpiesCountdown, loadRecentWords, rememberRecentWord, saveAllSpiesCountdown
} from '../core/storage.js';
import { getSideQuests, getWordPacks } from '../data/banks.js';
import { getLang, t } from '../i18n/index.js';
import { generateId, getRandomCryptoInt, shuffle } from '../utils/random.js';
import { normalizeWord } from '../utils/text.js';

export function initMatchPlayers() {
    let inputs = document.querySelectorAll('#name-inputs-container input');
    
    gameState.players = Array.from(inputs).map((inp) => {
        let pId = inp.dataset.playerId || generateId();
        let old = gameState.players.find(p => p.id === pId);

        return {
            id: pId,
            name: inp.value.trim(),
            score: old ? old.score : 0,
            isAlive: true,
            hasSeen: false,
            isSpectator: false,
            online: true,
            role: 'citizen',
            team: 'citizen',
            quest: null,
            stats: old ? old.stats : {
                sw: 0, cw: 0, spiesCaught: 0, vs: 0, bw: 0, bl: 0, spyGuesses: 0,
                innocentVotesReceived: 0, foolEscaped: 0, wagerProfit: 0, hiddenTieBreakerScore: 0,
                timesSpy: 0, timesFool: 0, wrongVotes: 0, totalCatchTimeSec: 0, citizensEliminatedBeforeCaught: 0
            }
        };
    });
}

/**
 * Whether the difficulty setting applies to this pool entry at all. It does not for a custom word (`_cat` is
 * 'custom', set in startNextRound): the player typed it in, so it has no real difficulty. The 'medium' it
 * carries (js/core/storage.js, cleanCustomWord) is only a stored default, and the rating an imported file may
 * hold is not a choice the player made either. If custom words ever get a difficulty the player picks, this
 * is the one place to change: return false for them, and `filterPoolByDifficulty` then filters them like any
 * other word.
 */
function ignoresDifficulty(word) {
    return word._cat === 'custom';
}

/**
 * The words of `pool` whose rating is one of the chosen difficulty levels, plus every custom word whatever its
 * rating (`ignoresDifficulty`), so difficulty only narrows the built-in words. `selection` is the `diff`
 * setting in any form `normalizeDifficulties` reads (the array of levels, or the single string older saves hold).
 * All three levels leave the pool as it is. When the filter would keep no word at all, the pool is used as it is
 * (the pool is never emptied by the filter); that cannot happen while the pool holds a custom word, because a
 * custom word is always kept, so it only covers a pool of built-in words none of which has a chosen rating.
 */
export function filterPoolByDifficulty(pool, selection) {
    const levels = normalizeDifficulties(selection);
    if (levels.length === DIFFICULTY_LEVELS.length) return pool;
    const filtered = pool.filter(w => ignoresDifficulty(w) || levels.includes(w.diff));
    return filtered.length > 0 ? filtered : pool;
}

/**
 * The words the next secret word is drawn from, and whether the match's used-words list has to start over.
 * `pool` is the word pool of the round (categories and difficulty already applied), `usedKeys` the keys
 * (`normalizeWord`) of the words already used in this match, `recentKeys` the keys remembered from earlier
 * matches (`loadRecentWords`). The rule, in this order:
 *
 * 1. Words used in this match are never drawn. If that leaves no word, every word of the pool is available again
 *    and `startOver` is true (the caller clears the used list); the recent list plays no part then.
 * 2. Otherwise, words in the recent list are left out as well, but only while the words that are neither used in
 *    this match nor recent are at least half of the whole pool (`fresh * 2 >= pool.length`). With fewer, the
 *    recent list is ignored and only rule 1 applies: a small pool (one category and one difficulty is about 16
 *    words) would otherwise run out of words that were not heard lately and stop varying.
 *
 * Neither rule can leave nothing: when no fresh word is left the half test fails, so the words of rule 1 are used.
 */
export function selectableWords(pool, usedKeys, recentKeys) {
    const used = new Set(usedKeys);
    const unused = pool.filter(w => !used.has(normalizeWord(w.word)));
    if (unused.length === 0) return { words: pool, startOver: true };
    const recent = new Set(recentKeys);
    const fresh = unused.filter(w => !recent.has(normalizeWord(w.word)));
    return { words: fresh.length * 2 >= pool.length ? fresh : unused, startOver: false };
}

/** A new countdown to the all-spies round: a random number of rounds in the range (the very first one on a device is shorter). */
function newAllSpiesCountdown(first) {
    const min = first ? ALL_SPIES_FIRST_GAP_MIN : ALL_SPIES_GAP_MIN;
    const max = first ? ALL_SPIES_FIRST_GAP_MAX : ALL_SPIES_GAP_MAX;
    return min + getRandomCryptoInt(max - min + 1);
}

/**
 * Counts the round that is being set up on the device's countdown (see ALL_SPIES_GAP_MIN in core/config.js) and says
 * whether it is the all-spies surprise round. Without the option nothing is read, written or drawn, so a match
 * without it behaves exactly as it always did. The first round of a match, and a table of fewer than
 * ALL_SPIES_MIN_PLAYERS, only wait: the countdown stays at 0 and the next round that may be one is the one.
 */
function drawAllSpiesRound() {
    if (gameState.settings.allSpies !== true) return false;
    const stored = loadAllSpiesCountdown();
    let left = Math.max(0, (stored === null ? newAllSpiesCountdown(true) : stored) - 1);
    const mayBe = gameState.round.num >= 1 && gameState.players.length >= ALL_SPIES_MIN_PLAYERS;
    const isAllSpies = left === 0 && mayBe;
    if (isAllSpies) left = newAllSpiesCountdown(false);
    saveAllSpiesCountdown(left);
    return isAllSpies;
}

export function startNextRound() {
    // The word, the hint, the category label and the quests all come from the language that is active now.
    const lang = getLang();
    const packs = getWordPacks(lang);
    // The texts stored from here on (hint titles, hints, the category label) are in this language, so the save
    // records it and a restore switches back to it (RESTORE_GAME in app/actions.js).
    gameState.match.lang = lang;
    let pool = [];
    const activeCats = (gameState.settings.cats && gameState.settings.cats.length > 0) ? gameState.settings.cats : BUILT_IN_CATEGORIES;
    
    activeCats.forEach(catKey => {
        if (catKey === 'custom') {
            const customWords = getCustomWords().map(w => ({ ...w, _cat: 'custom' }));
            pool.push(...customWords);
        } else if (Object.prototype.hasOwnProperty.call(packs, catKey)) {
            const mapped = packs[catKey].map(w => ({ ...w, _cat: catKey }));
            pool.push(...mapped);
        }
    });

    if (pool.length === 0) {
        pool = packs.places.map(w => ({ ...w, _cat: 'places' }));
    }

    pool = filterPoolByDifficulty(pool, gameState.settings.diff);

    // The words this player reported and asked not to see again (ui/reportModal.js) stay out of the pool, so a bad
    // word is not met twice. Custom words are the player's own and are never hidden, and a pool that would be left
    // empty is kept whole: the game must always have a word.
    const hiddenKeys = getHiddenWordKeys();
    if (hiddenKeys.size > 0) {
        const visible = pool.filter((w) => w._cat === 'custom' || !hiddenKeys.has(normalizeWord(w.word)));
        if (visible.length > 0) pool = visible;
    }

    const { words: availablePool, startOver } = selectableWords(pool, gameState.match.usedWordKeys, loadRecentWords());
    if (startOver) gameState.match.usedWordKeys = [];
    let chosen = availablePool[getRandomCryptoInt(availablePool.length)];
    const chosenKey = normalizeWord(chosen.word);
    gameState.match.usedWordKeys.push(chosenKey);
    // Remembered across matches (spy_recent_words), so the next match does not start with a word heard lately.
    rememberRecentWord(chosenKey);
    gameState.round.category = getCategoryLabel(chosen._cat || 'places');
    // Custom words carry an internal default 'medium' rating with no real
    // user-provided difficulty, so they must score as neutral (1.0x).
    gameState.round.wordDifficulty = (chosen._cat === 'custom') ? null : (chosen.diff || null);

    const activeHints = (gameState.settings.hints && gameState.settings.hints.length > 0) ? gameState.settings.hints : ['related_word'];
    gameState.round.currentHintType = activeHints[getRandomCryptoInt(activeHints.length)];

    // The all-spies surprise round: rare, and counted on the device across matches (drawAllSpiesRound above).
    const allSpiesRound = drawAllSpiesRound();
    gameState.round.allSpies = allSpiesRound;

    gameState.round.num++;
    gameState.round.roundId = generateId();
    gameState.round.pointsMap = {};
    gameState.round.history = [];
    gameState.round.eliminationsSoFar = 0;
    // The outcome of the round before (see buildHostRoundResult); an optional field, absent until a round ends.
    delete gameState.round.result;
    hostSecretState.processedRequestIds.clear();
    hostSecretState.votesCast = {};
    hostSecretState.wagersCast = {};
    hostSecretState.guessVerdict = null;
    
    hostSecretState.detectiveUsed = false;
    hostSecretState.detectiveInquiryResult = null;
    gameState.settings.detectiveUsed = false;

    gameState.localVoteIndex = 0;
    gameState.localWagerIndex = 0;
    session.voteHandoffDoneIndex = -1;
    session.wagerHandoffDoneIndex = -1;

    gameState.vote = {
        limit: gameState.settings.voteLimitEnabled ? gameState.settings.maxVotes : 999,
        targetId: null,
        pendingId: null,
        tieNote: ''
    };

    gameState.timer = {
        running: false,
        pausedSec: gameState.settings.timerMin * 60,
        reason: 'emergency',
        wasRunningBeforePanic: false,
        manualPause: false,
        pausesUsed: 0
    };

    gameState.players.forEach(p => {
        p.isSpectator = false;
        p.isAlive = true;
        p.hasSeen = false;
        p.role = 'citizen';
        p.team = 'citizen';
        p.quest = null;
        gameState.round.pointsMap[p.id] = 0;
    });

    hostSecretState.secretWord = chosen.word;
    hostSecretState.wordCategory = chosen._cat || 'places';
    hostSecretState.foolWord = chosen.foolWord || chosen.word;
    // A custom word with no hint (or one saved with another language's "no hint" text) reads in this language.
    const wordHint = displayHint(chosen.hint);
    hostSecretState.hint = wordHint;
    hostSecretState.roles = {};

    let activePlayers = gameState.players.filter(p => !p.isSpectator);
    let shuff = shuffle(activePlayers);
    // Only as many spies as were really assigned: the fool and the detective take the seats after them. In an
    // all-spies round every player is a spy, so there is no seat left for them, and the round counts for nobody's
    // statistics (nobody scores in it either: see resolveAllSpiesRound in game/resolution.js).
    const spyCount = allSpiesRound ? shuff.length : Math.min(gameState.settings.spiesCount, shuff.length - 1);
    for (let i = 0; i < spyCount; i++) {
        shuff[i].role = 'spy';
        shuff[i].team = 'spy';
        if (!allSpiesRound) shuff[i].stats.timesSpy = (shuff[i].stats.timesSpy || 0) + 1;
    }
    let cIdx = spyCount;
    if (gameState.settings.fool && shuff.length > cIdx) {
        shuff[cIdx].role = 'fool';
        shuff[cIdx].team = 'citizen';
        shuff[cIdx].stats.timesFool = (shuff[cIdx].stats.timesFool || 0) + 1;
        cIdx++;
    }
    if (gameState.settings.detective && shuff.length > cIdx) {
        shuff[cIdx].role = 'detective';
        shuff[cIdx].team = 'citizen';
    }

    activePlayers.forEach(p => {
        let hintTitle = t('role.hintTitle.word');
        let hint = "";
        if (p.role === 'spy') {
            const hintType = gameState.round.currentHintType;
            if (hintType === 'none') {
                hintTitle = t('role.hintTitle.hintType');
                hint = t('role.hint.none');
            } else if (hintType === 'category') {
                hintTitle = t('role.hintTitle.category');
                hint = gameState.round.category;
            } else if (hintType === 'first_letter') {
                hintTitle = t('role.hintTitle.firstLetter');
                hint = t('role.hint.firstLetter', { letter: chosen.word.charAt(0) });
            } else {
                hintTitle = t('role.hintTitle.related');
                hint = wordHint;
            }
        }
        hostSecretState.roles[p.id] = { role: p.role, team: p.team, hint, hintTitle };
    });

    if (gameState.settings.quests) {
        let qPool = shuffle(getSideQuests(lang));
        activePlayers.forEach((p, i) => p.quest = qPool[i % qPool.length]);
    }

    setPhase('reveal');
    return true;
}

export function calcDirectorTurn() {
    let alive = gameState.players.filter(p => p.isAlive && !p.isSpectator);
    if (alive.length < 2) return;
    let aC = {}, tC = {}; alive.forEach(p => { aC[p.id] = 0; tC[p.id] = 0; });
    gameState.round.history.forEach(h => { if (aC[h.a] !== undefined) aC[h.a]++; if (tC[h.t] !== undefined) tC[h.t]++; });
    let last = gameState.round.history[gameState.round.history.length - 1];

    let askers = alive.map(p => {
        let s = aC[p.id] * 3 + tC[p.id];
        if (last && p.id === last.a) s += 10;
        return { p, s };
    }).sort((a, b) => a.s - b.s);
    let asker = shuffle(askers.filter(x => x.s === askers[0].s))[0].p;

    let tars = alive.filter(p => p.id !== asker.id).map(p => {
        let s = tC[p.id] * 3 + aC[p.id];
        if (last && p.id === last.t) s += 10;
        return { p, s };
    }).sort((a, b) => a.s - b.s);
    let target = shuffle(tars.filter(x => x.s === tars[0].s))[0].p;

    gameState.round.history.push({ a: asker.id, t: target.id });
}

const CATEGORY_LABEL_KEYS = {
    places: 'setup.cat.places',
    jobs: 'setup.cat.jobs',
    foods: 'setup.cat.foods',
    objects: 'setup.cat.objects',
    vehicles: 'setup.cat.vehicles',
    animals: 'setup.cat.animals',
    sports: 'setup.cat.sports',
    events: 'setup.cat.events',
    concepts: 'setup.cat.concepts',
    custom: 'setup.cat.custom'
};

function getCategoryLabel(key) {
    return t(CATEGORY_LABEL_KEYS[key] || 'setup.cat.unknown');
}
