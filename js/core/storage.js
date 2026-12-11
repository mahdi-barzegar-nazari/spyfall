/**
 * localStorage persistence: saved match, player names, custom word bank, the setup options of the last match and the
 * words chosen most recently.
 */

import { ALL_SPIES_GAP_MAX, BUILT_IN_CATEGORIES, WORD_REPORT_REASONS, sanitizeSetupSettings } from './config.js';
import { SAVE_VERSION, gameState, serializeSecrets } from './state.js';
import { getLang, t, translationsOf } from '../i18n/index.js';
import { normalizeWord } from '../utils/text.js';

export function persist() {
    if (gameState.players.length > 0) {
        try {
            const combined = {
                version: SAVE_VERSION,
                state: gameState,
                secrets: serializeSecrets()
            };
            localStorage.setItem('spy_full_state_master', JSON.stringify(combined));
        } catch(e) {
            console.warn("Storage write restricted:", e);
        }
    }
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The number of a slot in a default name: Latin, Persian or Arabic-Indic digits. */
const SLOT_NUMBER = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9]+';

/** A regular expression for the whole text of `setup.player.default` in one language, `{n}` being any number. */
function defaultNamePattern(template) {
    return new RegExp(`^${template.split('{n}').map(escapeRegExp).join(SLOT_NUMBER)}$`);
}

/** True when `name` is exactly the default player name of a language `isLang` accepts ("Player 3" in English). */
function isDefaultNameOf(name, isLang) {
    if (typeof name !== 'string') return false;
    const text = name.trim();
    if (!text) return false;
    return Object.entries(translationsOf('setup.player.default')).some(([lang, template]) => isLang(lang) && defaultNamePattern(template).test(text));
}

/**
 * True when `name` is just the default name of a slot, in ANY supported language ("Player 3" in English, and
 * its Persian counterpart).
 * Such a name is not something the user typed, so it is never saved, and a saved one is not used: the slot
 * gets the default of the language that is active when it is drawn. The number is not compared with the
 * slot, so a typed "Player 7" in slot 1 counts as a default too; text around the pattern ("Player 3 the
 * Great") does not.
 */
export function isDefaultPlayerName(name) {
    return isDefaultNameOf(name, () => true);
}

/** Like `isDefaultPlayerName`, but only for the default names of the languages that are NOT the active one. */
export function isDefaultPlayerNameOfOtherLanguage(name) {
    const active = getLang();
    return isDefaultNameOf(name, (lang) => lang !== active);
}

/**
 * The saved names, one per slot. A name that is just a default of any language reads as '' ("no saved
 * name"), so the slot gets the current language's default; this also cleans what older versions saved.
 * A name the user typed is returned as it was saved.
 */
export function loadSavedNames() {
    try {
        const parsed = JSON.parse(localStorage.getItem('spy_saved_player_names'));
        return Array.isArray(parsed) ? parsed.map((name) => (isDefaultPlayerName(name) ? '' : name)) : [];
    } catch(e) { return []; }
}

/** Save the names of the setup form, one per slot. A default name is saved as '' (see `isDefaultPlayerName`). */
export function saveCurrentNames(names) {
    try {
        const kept = Array.isArray(names) ? names.map((name) => (isDefaultPlayerName(name) ? '' : name)) : names;
        localStorage.setItem('spy_saved_player_names', JSON.stringify(kept));
    } catch(e) {
        console.warn("Storage write restricted:", e);
    }
}

/** The key under which the setup options of the last match that was started are kept. */
export const SETUP_SETTINGS_KEY = 'spy_setup_settings';

/**
 * The format of what is kept under `SETUP_SETTINGS_KEY`: `{ version, settings }`. Version 2 is the current one; a
 * version 1 record (written before the ninth category, "concepts", existed) is read through `migrateFromVersion1`;
 * a record of any other version is ignored.
 */
export const SETUP_SETTINGS_VERSION = 2;

/** The built-in categories a version 1 record can know about: the ones that existed when it was written. */
const CATEGORIES_OF_VERSION_1 = ['places', 'jobs', 'foods', 'objects', 'vehicles', 'animals', 'sports', 'events'];

/**
 * A version 1 record knows only the first eight categories, so the ones added since (the ninth) are absent from it
 * whether or not the person would have wanted them. A person who had every topic of the time on was on "all topics",
 * and gets the new ones on as well, the way a new device does; anyone who had picked a set of their own keeps exactly
 * that set. (The record is written again, as version 2, the next time a match starts.)
 */
function migrateFromVersion1(settings) {
    if (!CATEGORIES_OF_VERSION_1.every((id) => settings.cats.includes(id))) return settings;
    const added = BUILT_IN_CATEGORIES.filter((id) => !CATEGORIES_OF_VERSION_1.includes(id) && !settings.cats.includes(id));
    return added.length ? { ...settings, cats: [...settings.cats, ...added] } : settings;
}

/**
 * The plain setup options of the match that was last started, as `sanitizeSetupSettings` returns them, or
 * `null` when there is nothing usable to restore: nothing saved, text that is not JSON, not a record of a version that is
 * read, or a storage that throws. `null` means the setup screen is left exactly as it is. A usable record is
 * never trusted: every field that is wrong in it (type, range, unknown id, spies that do not fit the players)
 * has the default of that field, and the other fields are kept.
 */
export function loadSetupSettings() {
    try {
        const parsed = JSON.parse(localStorage.getItem(SETUP_SETTINGS_KEY));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        if (parsed.version !== SETUP_SETTINGS_VERSION && parsed.version !== 1) return null;
        const settings = sanitizeSetupSettings(parsed.settings);
        return parsed.version === 1 ? migrateFromVersion1(settings) : settings;
    } catch(e) { return null; }
}

/**
 * Keep the setup options of a match that has just started. Only the plain options are written (`settings` goes
 * through `sanitizeSetupSettings`, which drops every key that is not one of them, `detectiveUsed` included):
 * never the player names (`spy_saved_player_names`), the custom words, the language, the theme or the sound.
 */
export function saveSetupSettings(settings) {
    try {
        localStorage.setItem(SETUP_SETTINGS_KEY, JSON.stringify({
            version: SETUP_SETTINGS_VERSION,
            settings: sanitizeSetupSettings(settings)
        }));
    } catch(e) {
        console.warn("Storage write restricted:", e);
    }
}

/** The key under which the normalized keys of the most recently chosen secret words are kept (a JSON array, newest last). */
export const RECENT_WORDS_KEY = 'spy_recent_words';

/** How many words are remembered: the list never holds more, when written or when read. */
export const RECENT_WORDS_LIMIT = 300;

/**
 * The longest key that is accepted. A custom word has at most 30 characters and the longest built-in key has 22,
 * so a longer text is not a word key of this game; the margin only covers `toLowerCase` making a text longer.
 */
export const RECENT_WORD_MAX_LENGTH = 60;

/** True for what can be a remembered key: a non-empty string of at most `RECENT_WORD_MAX_LENGTH` characters. */
function isRecentWordKey(key) {
    return typeof key === 'string' && key.length > 0 && key.length <= RECENT_WORD_MAX_LENGTH;
}

/**
 * The keys (`normalizeWord` of the word, see game/rounds.js) of the words chosen most recently, in the order they
 * were chosen, the newest last, at most `RECENT_WORDS_LIMIT` of them. What is stored is never trusted: anything
 * that is not a JSON array gives `[]`; inside an array an entry that is not a short non-empty string is skipped
 * (the others are kept), a key that appears twice counts once, at its newest place, and only the newest
 * `RECENT_WORDS_LIMIT` are returned. A storage that throws gives `[]`.
 */
export function loadRecentWords() {
    try {
        const parsed = JSON.parse(localStorage.getItem(RECENT_WORDS_KEY));
        if (!Array.isArray(parsed)) return [];
        const seen = new Set();
        const newestFirst = [];
        for (let i = parsed.length - 1; i >= 0 && newestFirst.length < RECENT_WORDS_LIMIT; i--) {
            const key = parsed[i];
            if (!isRecentWordKey(key) || seen.has(key)) continue;
            seen.add(key);
            newestFirst.push(key);
        }
        return newestFirst.reverse();
    } catch(e) { return []; }
}

/**
 * Remember that the word with this key has just been chosen: it goes last in the list (moved there if it was
 * already in it, so a key is in the list once), and the list is cut to the newest `RECENT_WORDS_LIMIT`. A key
 * that cannot be remembered (`isRecentWordKey`) and a storage that throws change nothing.
 */
export function rememberRecentWord(key) {
    if (!isRecentWordKey(key)) return;
    try {
        const list = loadRecentWords().filter((kept) => kept !== key);
        list.push(key);
        localStorage.setItem(RECENT_WORDS_KEY, JSON.stringify(list.slice(-RECENT_WORDS_LIMIT)));
    } catch(e) {
        console.warn("Storage write restricted:", e);
    }
}

/** The key under which the word reports of this device are kept (a JSON array, see `loadWordReports`). */
export const WORD_REPORTS_KEY = 'spy_word_reports';

/** At most this many reports are kept; the oldest go first. */
export const WORD_REPORTS_LIMIT = 100;

/** The longest word, decoy or hint a report keeps (the banks never have longer ones). */
const WORD_REPORT_TEXT_MAX = 40;

/** A text a report keeps: a trimmed non-empty string of at most `WORD_REPORT_TEXT_MAX` characters, else null. */
function reportText(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    return text.length > 0 && text.length <= WORD_REPORT_TEXT_MAX ? text : null;
}

/**
 * One stored report as it is allowed to be: `{ lang, cat, word, foolWord, hint, reasons, hide }`, or null when it
 * cannot be one. The word, the category (a built-in one: a custom word is the player's own and is never reported)
 * and the language are required; the decoy and the hint may be empty; `reasons` keeps only the known codes, once
 * each, in the order of `WORD_REPORT_REASONS`; `hide` is true only when it is exactly `true`.
 */
function sanitizeWordReport(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const word = reportText(raw.word);
    const lang = typeof raw.lang === 'string' && /^[a-z]{2}$/.test(raw.lang) ? raw.lang : null;
    if (!word || !lang || !BUILT_IN_CATEGORIES.includes(raw.cat)) return null;
    const asked = Array.isArray(raw.reasons) ? raw.reasons : [];
    return {
        lang,
        cat: raw.cat,
        word,
        foolWord: reportText(raw.foolWord) || '',
        hint: reportText(raw.hint) || '',
        reasons: WORD_REPORT_REASONS.filter((code) => asked.includes(code)),
        hide: raw.hide === true
    };
}

/**
 * The reports of this device, oldest first. What is stored is never trusted: anything that is not a JSON array
 * gives `[]`; an entry that cannot be a report is skipped (the others are kept); a word that appears twice
 * counts once (`normalizeWord`, the newest report wins); only the newest `WORD_REPORTS_LIMIT` are returned.
 * A storage that throws gives `[]`.
 */
export function loadWordReports() {
    try {
        const parsed = JSON.parse(localStorage.getItem(WORD_REPORTS_KEY));
        if (!Array.isArray(parsed)) return [];
        const byKey = new Map();
        for (const raw of parsed) {
            const report = sanitizeWordReport(raw);
            if (!report) continue;
            const key = normalizeWord(report.word);
            byKey.delete(key);
            byKey.set(key, report);
        }
        return Array.from(byKey.values()).slice(-WORD_REPORTS_LIMIT);
    } catch(e) { return []; }
}

/**
 * Keep a report. A report of a word that is already reported joins it: the reasons are added, the decoy and hint
 * are the new ones, and the word stays hidden if either said so; it moves to the newest place. Returns the stored
 * report, or null when `raw` cannot be a report or the storage refuses.
 */
export function addWordReport(raw) {
    const report = sanitizeWordReport(raw);
    if (!report) return null;
    try {
        const key = normalizeWord(report.word);
        const list = loadWordReports();
        const earlier = list.find((kept) => normalizeWord(kept.word) === key);
        if (earlier) {
            report.reasons = WORD_REPORT_REASONS.filter((code) => earlier.reasons.includes(code) || report.reasons.includes(code));
            report.hide = earlier.hide || report.hide;
        }
        const next = list.filter((kept) => normalizeWord(kept.word) !== key);
        next.push(report);
        localStorage.setItem(WORD_REPORTS_KEY, JSON.stringify(next.slice(-WORD_REPORTS_LIMIT)));
        return report;
    } catch(e) {
        console.warn("Storage write restricted:", e);
        return null;
    }
}

/** Forget the report of one word (its key is `normalizeWord`), so that word comes back if it was hidden. */
export function removeWordReport(word) {
    try {
        const key = normalizeWord(String(word));
        const next = loadWordReports().filter((kept) => normalizeWord(kept.word) !== key);
        localStorage.setItem(WORD_REPORTS_KEY, JSON.stringify(next));
    } catch(e) {}
}

/** Forget every report, so every hidden word comes back. */
export function clearWordReports() {
    try { localStorage.removeItem(WORD_REPORTS_KEY); } catch(e) {}
}

/** The keys (`normalizeWord`) of the words this player asked not to see again. */
export function getHiddenWordKeys() {
    return new Set(loadWordReports().filter((report) => report.hide).map((report) => normalizeWord(report.word)));
}

/**
 * The key under which the countdown to the next all-spies round is kept (a JSON whole number of rounds left, see
 * ALL_SPIES_GAP_MIN in core/config.js and drawAllSpiesRound in game/rounds.js).
 */
export const ALL_SPIES_COUNTDOWN_KEY = 'spy_all_spies_countdown';

/**
 * The rounds left until the next all-spies round, or null when nothing usable is stored: a first visit, a value that
 * is not a whole number from 0 to ALL_SPIES_GAP_MAX, or a storage that throws (what is stored is never trusted).
 */
export function loadAllSpiesCountdown() {
    try {
        const value = JSON.parse(localStorage.getItem(ALL_SPIES_COUNTDOWN_KEY));
        return Number.isInteger(value) && value >= 0 && value <= ALL_SPIES_GAP_MAX ? value : null;
    } catch(e) { return null; }
}

/** Store the rounds left. Anything that is not a whole number from 0 to ALL_SPIES_GAP_MAX, and a storage that throws, change nothing. */
export function saveAllSpiesCountdown(rounds) {
    if (!Number.isInteger(rounds) || rounds < 0 || rounds > ALL_SPIES_GAP_MAX) return;
    try {
        localStorage.setItem(ALL_SPIES_COUNTDOWN_KEY, JSON.stringify(rounds));
    } catch(e) {
        console.warn("Storage write restricted:", e);
    }
}

export function getCustomWords() {
    try {
        const parsed = JSON.parse(localStorage.getItem('spy_custom_words'));
        return Array.isArray(parsed) ? parsed.map(cleanCustomWord).filter(Boolean) : [];
    } catch(e) { return []; }
}

export function saveCustomWords(list) {
    try {
        localStorage.setItem('spy_custom_words', JSON.stringify(list));
    } catch(e) {
        console.warn("Storage write restricted:", e);
    }
}

export function cleanCustomWord(w) {
    if (!w || typeof w !== 'object') return null;
    const word = String(w.word || '').trim();
    const foolWord = String(w.foolWord || word).trim();
    // No hint is stored as '' (never as the "no hint" text of one language); `displayHint` words it on use.
    const hint = String(w.hint || '').trim();
    if (!word || word.length > 30) return null;
    if (foolWord.length > 30) return null;
    if (hint.length > 30) return null;
    return {
        word,
        foolWord,
        hint,
        diff: ['easy', 'medium', 'hard'].includes(w.diff) ? w.diff : 'medium'
    };
}

/**
 * The hint to show for a custom word's `hint`: the stored text, or the "no hint" text of the ACTIVE language
 * when there is none. An empty hint (what is stored now) and a legacy stored "no hint" text of any language
 * (saved by an older version in whatever language was active) both read that way.
 */
export function displayHint(hint) {
    const text = String(hint == null ? '' : hint).trim();
    if (!text || Object.values(translationsOf('setup.hint.none')).includes(text)) return t('setup.hint.none');
    return text;
}
