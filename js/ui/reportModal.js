/**
 * The "report this word" window of the result screen (game/wordReports.js has the data side). Small on purpose: a
 * quiet button under the secret word opens a window where the reasons are optional, and two choices: report, or
 * report and never see this word again on this phone. Hiding a word and deleting the reports both ask once more
 * ("sure?") right inside the window, so a stray tap cannot take a word away. Reports stay on the phone; the player
 * can send them to the author as one text (share sheet, else the clipboard).
 */
import { WORD_REPORT_REASONS } from '../core/config.js';
import { dispatch } from '../core/dispatch.js';
import { addWordReport, clearWordReports, loadWordReports } from '../core/storage.js';
import { buildReportMessage, reportableWord } from '../game/wordReports.js';
import { formatNumber, t } from '../i18n/index.js';
import { normalizeWord } from '../utils/text.js';
import { showToast } from './feedback.js';
import { syncCheckboxChipVisuals } from './setup.js';

/** What the "sure?" row is asking about: 'hide' (this word), 'clear' (all reports), or null when it is not shown. */
let pendingQuestion = null;

const el = (id) => document.getElementById(id);

/** True when the word of this round is already among the stored reports. */
function isReported(word) {
    const key = normalizeWord(word.word);
    return loadWordReports().some((report) => normalizeWord(report.word) === key);
}

/**
 * The quiet button under the secret word: shown for a built-in word only, and it says "reported" once the word was
 * (it still opens the window, where the reports can be sent or deleted).
 */
export function renderReportButton() {
    const button = el('btn-report-word');
    if (!button) return;
    const word = reportableWord();
    button.classList.toggle('hidden', !word);
    if (word) button.textContent = t(isReported(word) ? 'report.done' : 'report.open');
}

/** The parts of the window that depend on what is stored: the form (or "already reported"), the saved reports row. */
function renderWindow() {
    const word = reportableWord();
    const reported = word ? isReported(word) : false;
    el('report-form').classList.toggle('hidden', reported);
    el('report-already').classList.toggle('hidden', !reported);
    const count = loadWordReports().length;
    el('report-saved').classList.toggle('hidden', count === 0);
    el('report-saved-count').textContent = count > 0 ? t('report.stored', { n: formatNumber(count) }) : '';
}

/** Hide the "sure?" row and show the choices again. */
function endQuestion() {
    pendingQuestion = null;
    el('report-confirm').classList.add('hidden');
    el('report-actions').classList.remove('hidden');
}

/** Open the window for the word of the round that just ended. */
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

/** Ask "sure?" in the window before a word is hidden or the reports are deleted. */
function askToConfirm(kind) {
    pendingQuestion = kind;
    const word = reportableWord();
    el('report-confirm-text').textContent = t(kind === 'hide' ? 'report.confirm.hide' : 'report.confirm.clear', { word: word ? word.word : '' });
    el('report-confirm').classList.remove('hidden');
    el('report-actions').classList.add('hidden');
    // The safe answer has the focus, so a stray Enter or tap never confirms.
    el('btn-report-confirm-no').focus();
}

/** The answer to the "sure?" row. */
function answerQuestion(yes) {
    const kind = pendingQuestion;
    endQuestion();
    if (!yes || !kind) return;
    if (kind === 'hide') {
        saveReport(true);
        return;
    }
    clearWordReports();
    showToast(t('report.cleared'));
    renderWindow();
    renderReportButton();
}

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

/** Send all stored reports as one text: through the share sheet when the phone has one, else to the clipboard. */
export async function sendReports() {
    const reports = loadWordReports();
    if (reports.length === 0) return;
    const text = buildReportMessage(reports);
    if (typeof navigator.share === 'function') {
        try {
            await navigator.share({ text });
            return;
        } catch(e) {
            if (e && e.name === 'AbortError') return;
        }
    }
    showToast(t(await copyText(text) ? 'report.copied' : 'report.copyFailed'));
}

/** Connect the buttons of the button and the window. */
export function bindReportModal() {
    el('btn-report-word').onclick = openReportModal;
    el('btn-report-save').onclick = () => saveReport(false);
    el('btn-report-hide').onclick = () => askToConfirm('hide');
    el('btn-report-confirm-yes').onclick = () => answerQuestion(true);
    el('btn-report-confirm-no').onclick = () => answerQuestion(false);
    el('btn-report-send').onclick = sendReports;
    el('btn-report-clear').onclick = () => askToConfirm('clear');
    el('btn-report-close').onclick = () => {
        endQuestion();
        dispatch({ type: 'CLOSE_MODAL', payload: 'report-modal' });
    };
    el('report-reasons').addEventListener('change', () => syncCheckboxChipVisuals('report-reasons', 'chip-item'));
}
