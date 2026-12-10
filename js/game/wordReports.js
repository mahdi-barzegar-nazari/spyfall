/**
 * Word reports: what a player can tell about the word of the round that just ended (ui/reportModal.js draws the
 * screen). Two things come out of a report, both on this device only, with no server: the word may be hidden so it
 * is never drawn again on this phone (game/rounds.js asks `getHiddenWordKeys`), and the report can be sent to the
 * author as a short text (`buildReportMessage`) through the share sheet or the clipboard.
 */
import { BUILT_IN_CATEGORIES } from '../core/config.js';
import { gameState, hostSecretState } from '../core/state.js';

/**
 * The word of the current round as a report would describe it: `{ lang, cat, word, foolWord, hint }`, or null when
 * there is nothing to report: no word yet, a custom word (the player's own: nothing for the author to fix), or a
 * match saved before the category was kept.
 */
export function reportableWord() {
    const word = hostSecretState.secretWord;
    const cat = hostSecretState.wordCategory;
    if (!word || !BUILT_IN_CATEGORIES.includes(cat)) return null;
    return {
        lang: gameState.match.lang,
        cat,
        word,
        foolWord: hostSecretState.foolWord && hostSecretState.foolWord !== word ? hostSecretState.foolWord : '',
        hint: hostSecretState.hint || ''
    };
}

/**
 * The text of a report for the author: one line a word, written the same way whatever language the player uses
 * (the reasons are the codes of `WORD_REPORT_REASONS`), so reports can be pasted next to the word-bank reviews.
 * `reports` are the stored reports (`loadWordReports`).
 */
export function buildReportMessage(reports) {
    const lines = reports.map((r, i) => {
        const parts = [`${i + 1}) ${r.lang}/${r.cat}: ${r.word}`];
        if (r.foolWord) parts.push(`decoy: ${r.foolWord}`);
        if (r.hint) parts.push(`hint: ${r.hint}`);
        if (r.reasons.length) parts.push(r.reasons.join(', '));
        return parts.join(' | ');
    });
    return ['Spy game: word report', ...lines].join('\n');
}
