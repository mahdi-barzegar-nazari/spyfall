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

/** One line a report, the same shape whatever language the player uses (the reasons are the codes of `WORD_REPORT_REASONS`). */
function reportLine(r, i) {
    const parts = [`${i + 1}) ${r.lang}/${r.cat}: ${r.word}`];
    if (r.foolWord) parts.push(`decoy: ${r.foolWord}`);
    if (r.hint) parts.push(`hint: ${r.hint}`);
    if (r.reasons.length) parts.push(r.reasons.join(', '));
    if (r.hide) parts.push('hidden');
    return parts.join(' | ');
}

/** The header lines: what the author needs to know about the phone that sends it. */
function reportHeader(info, count) {
    const lines = ['Spy game: word report'];
    if (info.version) lines.push(`version: ${info.version}`);
    if (info.build) lines.push(`build: ${info.build}`);
    if (info.lang) lines.push(`language: ${info.lang}`);
    if (info.date) lines.push(`date: ${info.date}`);
    lines.push(`reports: ${count}`);
    return lines;
}

/**
 * The whole report as text, for a file: the header (`info` is `{ version, build, lang, date }`, every part
 * optional), one readable line a word, and at the end the same reports as one line of JSON for the author's tools.
 * `reports` are the stored reports (`loadWordReports`).
 */
export function buildReportMessage(reports, info = {}) {
    return [...reportHeader(info, reports.length), '', ...reports.map(reportLine), '', '--- data ---', JSON.stringify(reports)].join('\n');
}

/** The name of the report file: the version is in it so two files from two versions are not mixed up. */
export function reportFileName(info = {}) {
    return `spy-word-report${info.version ? `-${info.version}` : ''}.txt`;
}

/**
 * A `mailto:` link to `to` with the same text cut to fit a link: a mail app takes about two thousand characters,
 * and a Persian letter is six of them once encoded, so only the first reports go in and the line at the end says how
 * many are left (the report file has all of them). `maxLength` is the longest link allowed.
 */
export function buildMailtoLink(reports, info, to, maxLength = 1800) {
    const subject = `Spy game: word report${info && info.version ? ` (v${info.version})` : ''}`;
    const head = reportHeader(info || {}, reports.length);
    const lines = reports.map(reportLine);
    const link = (shown) => {
        const body = [...head, '', ...lines.slice(0, shown), ...(shown < lines.length ? [`... and ${lines.length - shown} more (see the attached file)`] : [])].join('\n');
        return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    };
    let shown = lines.length;
    while (shown > 0 && link(shown).length > maxLength) shown--;
    return link(shown);
}
