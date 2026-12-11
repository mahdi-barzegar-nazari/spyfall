/**
 * Word reports on screen (game/wordReports.js has the data side). Two places:
 *
 *  - The result screen: a quiet button under the secret word opens a small window where the reasons are optional and
 *    there are two choices, report, or report and never see this word again on this phone. Hiding a word asks "sure?"
 *    inside the window, so a stray tap cannot take a word away.
 *  - The custom-words window: a section "Reported words" lists the reports with a bin each (it removes that report and
 *    brings the word back), "Delete all" (it asks "sure?" too), and the ways to send the reports to the author: an
 *    email with the report as a file (so its length does not matter), or the text for an Instagram message.
 *
 * Reports stay on the phone. Nothing is sent unless the player sends it.
 */
import { APP_VERSION, BUILD_HASH } from '../core/buildInfo.js';
import { FEEDBACK_EMAIL, FEEDBACK_INSTAGRAM_URL, WORD_REPORT_REASONS } from '../core/config.js';
import { dispatch } from '../core/dispatch.js';
import { addWordReport, clearWordReports, loadWordReports, removeWordReport } from '../core/storage.js';
import { buildMailtoLink, buildReportMessage, reportFileName, reportableWord } from '../game/wordReports.js';
import { formatNumber, getLang, t } from '../i18n/index.js';
import { escapeHtml, normalizeWord } from '../utils/text.js';
import { showToast } from './feedback.js';
import { syncCheckboxChipVisuals } from './setup.js';

/** What the "sure?" row of the report window is asking about: 'hide' (this word), or null when it is not shown. */
let pendingQuestion = null;

const el = (id) => document.getElementById(id);

/** What the author needs to know about the phone that sends a report. */
export function reportInfo() {
    // A source checkout has no version or hash (they are the placeholders `__...__`): it says so.
    const dev = [APP_VERSION, BUILD_HASH].some((value) => typeof value !== 'string' || value.startsWith('__'));
    return { version: dev ? 'dev' : APP_VERSION, build: dev ? 'dev' : BUILD_HASH, lang: getLang(), date: new Date().toISOString().slice(0, 10) };
}

/** The reason code as its short text in the active language. */
function reasonText(code) {
    const keys = { OBSCURE: 'obscure', WRONG_CATEGORY: 'wrongCategory', BAD_HINT: 'badHint', BAD_FOOL: 'badFool', SENSITIVE: 'sensitive', SPELLING_OR_DUPLICATE: 'spellingOrDuplicate' };
    return keys[code] ? t(`report.reason.${keys[code]}`) : code;
}

/** True when the word of this round is already among the stored reports. */
function isReported(word) {
    const key = normalizeWord(word.word);
    return loadWordReports().some((report) => normalizeWord(report.word) === key);
}

/**
 * The quiet button under the secret word: shown for a built-in word only, and it says "reported" once the word was
 * (it still opens the window, which then shows the link to the list).
 */
export function renderReportButton() {
    const button = el('btn-report-word');
    if (!button) return;
    const word = reportableWord();
    button.classList.toggle('hidden', !word);
    if (word) button.textContent = t(isReported(word) ? 'report.done' : 'report.open');
}

/** The parts of the report window that depend on what is stored. */
function renderWindow() {
    const word = reportableWord();
    const reported = word ? isReported(word) : false;
    el('report-form').classList.toggle('hidden', reported);
    el('report-already').classList.toggle('hidden', !reported);
    const count = loadWordReports().length;
    el('btn-report-list').classList.toggle('hidden', count === 0);
    el('btn-report-list').textContent = count > 0 ? t('report.listLink', { n: formatNumber(count) }) : '';
}

/** Hide the "sure?" row and show the choices again. */
function endQuestion() {
    pendingQuestion = null;
    el('report-confirm').classList.add('hidden');
    el('report-actions').classList.remove('hidden');
}

/** Open the report window for the word of the round that just ended. */
export function openReportModal() {
    const word = reportableWord();
    if (!word) return;
    el('report-word-line').textContent = t('report.word', { word: word.word, hint: word.hint || '—', fool: word.foolWord || '—' });
    el('report-reasons').querySelectorAll('input[type="checkbox"]').forEach((box) => { box.checked = false; });
    syncCheckboxChipVisuals('report-reasons', 'chip-item');
    endQuestion();
    renderWindow();
    dispatch({ type: 'OPEN_MODAL', payload: 'report-modal' });
}

/** The reasons that are ticked, as codes. */
function selectedReasons() {
    return Array.from(el('report-reasons').querySelectorAll('input[type="checkbox"]'))
        .filter((box) => box.checked && WORD_REPORT_REASONS.includes(box.value))
        .map((box) => box.value);
}

/** Keep the report of this round's word (hidden for good when `hide`), then close the window. */
function saveReport(hide) {
    const word = reportableWord();
    if (!word) return;
    const stored = addWordReport({ ...word, reasons: selectedReasons(), hide });
    if (!stored) {
        showToast(t('report.failed'));
        return;
    }
    dispatch({ type: 'CLOSE_MODAL', payload: 'report-modal' });
    showToast(t(hide ? 'report.savedHidden' : 'report.saved'));
    renderReportButton();
}

/** Ask "sure?" in the report window before a word is hidden. */
function askToHide() {
    pendingQuestion = 'hide';
    const word = reportableWord();
    el('report-confirm-text').textContent = t('report.confirm.hide', { word: word ? word.word : '' });
    el('report-confirm').classList.remove('hidden');
    el('report-actions').classList.add('hidden');
    // The safe answer has the focus, so a stray Enter or tap never confirms.
    el('btn-report-confirm-no').focus();
}

/** The answer to the "sure?" row of the report window. */
function answerHideQuestion(yes) {
    const asked = pendingQuestion;
    endQuestion();
    if (yes && asked === 'hide') saveReport(true);
}

// ---------------------------------------------------------------------------------------------------------------
// The list, in the custom-words window
// ---------------------------------------------------------------------------------------------------------------

/** True while the "delete all?" question of the list is on screen. */
let clearAsked = false;

/** True while the section is unfolded (a button folds it: a `<details>` would be the second kind in the page). */
let reportedOpen = false;

/** Draw the fold: the arrow and text of the header, `aria-expanded`, and the body shown or hidden. */
function applyReportedFold() {
    const count = loadWordReports().length;
    const summary = el('reported-words-summary');
    summary.textContent = `${reportedOpen ? '▾' : '▸'} ${t('report.listTitle', { n: formatNumber(count) })}`;
    summary.setAttribute('aria-expanded', String(reportedOpen));
    el('reported-words-body').classList.toggle('hidden', !reportedOpen);
}

function endClearQuestion() {
    clearAsked = false;
    el('reported-confirm').classList.add('hidden');
    el('reported-actions').classList.remove('hidden');
    el('btn-report-clear').classList.remove('hidden');
}

/**
 * Draw the section "Reported words" of the custom-words window: it is there only while there are reports. `open`
 * says how the fold should be: `true` unfolds it (the link of the report window), `false` folds it (the window was
 * just opened), and nothing keeps it as it is (a report was removed).
 */
export function renderReportedList(open) {
    const reports = loadWordReports();
    el('reported-words').classList.toggle('hidden', reports.length === 0);
    if (open === true && reports.length > 0) reportedOpen = true;
    else if (open === false) reportedOpen = false;
    endClearQuestion();
    applyReportedFold();
    el('btn-report-copy-email').textContent = `${FEEDBACK_EMAIL} 📋`;
    const list = el('reported-words-list');
    list.innerHTML = '';
    reports.forEach((report) => {
        const row = document.createElement('div');
        row.className = 'toggle-item p-6-10';
        const info = document.createElement('div');
        info.className = 'flex-1';
        const reasons = report.reasons.map(reasonText);
        if (report.hide) reasons.unshift(t('report.hiddenTag'));
        info.innerHTML = `<strong>${escapeHtml(report.word)}</strong> <span class="color-secondary u-fs-075">${reasons.length ? `(${escapeHtml(reasons.join(' · '))})` : ''}</span>`;
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.className = 'btn btn-ghost btn-sm color-rose w-auto m-0';
        bin.textContent = '🗑️';
        bin.setAttribute('aria-label', t('report.remove.aria', { word: report.word }));
        bin.addEventListener('click', () => {
            removeWordReport(report.word);
            renderReportedList();
            renderReportButton();
        });
        row.appendChild(info);
        row.appendChild(bin);
        list.appendChild(row);
    });
}

/** Ask "sure?" before all reports are deleted. */
function askToClear() {
    clearAsked = true;
    el('reported-confirm-text').textContent = t('report.confirm.clear', { word: '' });
    el('reported-confirm').classList.remove('hidden');
    el('reported-actions').classList.add('hidden');
    el('btn-report-clear').classList.add('hidden');
    el('btn-reported-confirm-no').focus();
}

function answerClearQuestion(yes) {
    const asked = clearAsked;
    endClearQuestion();
    if (!yes || !asked) return;
    clearWordReports();
    showToast(t('report.cleared'));
    renderReportedList();
    renderReportButton();
}

// ---------------------------------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------------------------------

/** Put `text` on the clipboard; true when it worked. */
async function copyText(text) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch(e) {}
    try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.className = 'sr-only';
        document.body.appendChild(area);
        area.select();
        const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
        document.body.removeChild(area);
        return Boolean(copied);
    } catch(e) { return false; }
}

/** Open a link (a mail app, a web page) the way a tap on a link would. */
function openLink(url, newTab = false) {
    const a = document.createElement('a');
    a.href = url;
    if (newTab) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

/** Save a file to the phone, the way the custom words backup is saved. */
function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Send the reports by email, with the whole report as a text file, so the length of the report does not matter.
 * With a share sheet that takes files (most phones) the file goes to the mail app the player picks; the author's
 * address is on screen below the button. Without one, the file is saved to the phone and a mail app opens already
 * addressed to the author, with the first reports in the text.
 */
export async function sendReportsByEmail() {
    const reports = loadWordReports();
    if (reports.length === 0) return;
    const info = reportInfo();
    const text = buildReportMessage(reports, info);
    const file = new File([text], reportFileName(info), { type: 'text/plain' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }) && typeof navigator.share === 'function') {
        try {
            await navigator.share({ files: [file], title: `Spy game: word report (v${info.version})` });
            return;
        } catch(e) {
            if (e && e.name === 'AbortError') return;
        }
    }
    downloadFile(file);
    showToast(t('report.fileSaved'));
    openLink(buildMailtoLink(reports, info, FEEDBACK_EMAIL));
}

/** Copy the reports as text, then open the author's Instagram page, for a message. */
export async function sendReportsByInstagram() {
    const reports = loadWordReports();
    if (reports.length === 0) return;
    const copied = await copyText(buildReportMessage(reports, reportInfo()));
    showToast(t(copied ? 'report.copiedInsta' : 'report.copyFailed'));
    openLink(FEEDBACK_INSTAGRAM_URL, true);
}

/** Copy the author's email address. */
async function copyEmailAddress() {
    showToast(t(await copyText(FEEDBACK_EMAIL) ? 'report.addressCopied' : 'report.copyFailed'));
}

/** Connect the buttons of the report window and of the list. */
export function bindReportModal() {
    el('btn-report-word').onclick = openReportModal;
    el('btn-report-save').onclick = () => saveReport(false);
    el('btn-report-hide').onclick = askToHide;
    el('btn-report-confirm-yes').onclick = () => answerHideQuestion(true);
    el('btn-report-confirm-no').onclick = () => answerHideQuestion(false);
    el('btn-report-list').onclick = () => {
        endQuestion();
        dispatch({ type: 'CLOSE_MODAL', payload: 'report-modal' });
        dispatch({ type: 'OPEN_MODAL', payload: 'custom-words-modal' });
        renderReportedList(true);
    };
    el('btn-report-close').onclick = () => {
        endQuestion();
        dispatch({ type: 'CLOSE_MODAL', payload: 'report-modal' });
    };
    el('report-reasons').addEventListener('change', () => syncCheckboxChipVisuals('report-reasons', 'chip-item'));
    el('reported-words-summary').onclick = () => {
        reportedOpen = !reportedOpen;
        applyReportedFold();
    };
    el('btn-report-email').onclick = sendReportsByEmail;
    el('btn-report-insta').onclick = sendReportsByInstagram;
    el('btn-report-copy-email').onclick = copyEmailAddress;
    el('btn-report-clear').onclick = askToClear;
    el('btn-reported-confirm-yes').onclick = () => answerClearQuestion(true);
    el('btn-reported-confirm-no').onclick = () => answerClearQuestion(false);
}
