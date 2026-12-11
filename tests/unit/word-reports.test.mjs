/**
 * Word reports (core/storage.js, game/wordReports.js, game/rounds.js, ui/reportModal.js): a player can report the word
 * of the round that just ended, hide it for good on this phone, and send the reports to the author as one text.
 * Pinned: what is stored (and that bad storage is survived), the words that are hidden never come back in a draw
 * unless nothing else is left, custom words are never touched, the window asks "sure?" before it hides a word or
 * deletes the reports, and the text that is sent.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, describe, it } from 'node:test';
import { BUILT_IN_CATEGORIES, WORD_REPORT_REASONS } from '../../js/core/config.js';
import { gameState, hostSecretState } from '../../js/core/state.js';
import { WORD_PACKS } from '../../js/data/wordPacks.js';
import { formatNumber, t } from '../../js/i18n/index.js';
import { normalizeWord } from '../../js/utils/text.js';
import { installFakeEnv } from './helpers/fakeEnv.mjs';
import { makePlayers, useGameHarness } from './helpers/harness.mjs';

const env = installFakeEnv();
const { WORD_REPORTS_KEY, WORD_REPORTS_LIMIT, addWordReport, clearWordReports, getHiddenWordKeys, loadWordReports, removeWordReport } = await import('../../js/core/storage.js');
const { buildMailtoLink, buildReportMessage, reportFileName, reportableWord } = await import('../../js/game/wordReports.js');
const { startNextRound } = await import('../../js/game/rounds.js');
const { restoreSecrets, serializeSecrets } = await import('../../js/core/state.js');
const { bindReportModal, openReportModal, renderReportButton, renderReportedList, reportInfo, sendReportsByEmail, sendReportsByInstagram } = await import('../../js/ui/reportModal.js');
const { FEEDBACK_EMAIL, FEEDBACK_INSTAGRAM_URL } = await import('../../js/core/config.js');

const { actions } = useGameHarness(env, { setup: buildWindow });
after(() => env.uninstall());

// ---------------------------------------------------------------------------------------------------------------
// The fake window: the elements reportModal.js touches
// ---------------------------------------------------------------------------------------------------------------

let reasonBoxes;

function buildWindow() {
    const withToggle = (id) => {
        const element = env.el(id);
        element.classList.toggle = (cls, on) => (on ? element.classes.add(cls) : element.classes.delete(cls));
        return element;
    };
    for (const id of ['btn-report-word', 'report-form', 'report-already', 'btn-report-list', 'report-actions', 'report-confirm', 'reported-words',
        'reported-words-body', 'reported-actions', 'btn-report-clear', 'reported-confirm']) withToggle(id);
    for (const id of ['report-word-line', 'report-confirm-text', 'reported-confirm-text', 'reported-words-summary', 'btn-report-copy-email']) env.el(id);
    for (const id of ['btn-report-confirm-no', 'btn-reported-confirm-no']) env.el(id).focus = () => { env.el(id).focused = true; };
    for (const id of ['btn-report-save', 'btn-report-hide', 'btn-report-confirm-yes', 'btn-reported-confirm-yes', 'btn-report-close', 'btn-report-email', 'btn-report-insta']) env.el(id);
    env.el('reported-words-summary').setAttribute = (key, value) => { env.el('reported-words-summary').attrs = { ...env.el('reported-words-summary').attrs, [key]: value }; };
    // A real element empties itself when its innerHTML is set to ''; the fake one does not.
    const list = env.el('reported-words-list');
    Object.defineProperty(list, 'innerHTML', { get() { return this.html || ''; }, set(value) { this.html = value; if (value === '') this.children = []; } });
    env.el('toast-container');
    reasonBoxes = WORD_REPORT_REASONS.map((value) => {
        const wrap = { classList: { toggle: () => {}, add: () => {}, remove: () => {} } };
        return { value, checked: false, closest: () => wrap };
    });
    const reasons = env.el('report-reasons');
    reasons.querySelectorAll = () => reasonBoxes;
    reasons.addEventListener = () => {};
    bindReportModal();
}

const click = (id) => env.el(id).onclick();
const shown = (id) => !env.el(id).classes.has('hidden');
const toasts = () => env.toasts();

/** A word of the round that just ended, as startNextRound leaves it (a built-in one by default). */
function giveRoundWord(overrides = {}) {
    gameState.match.lang = 'fa';
    Object.assign(hostSecretState, { secretWord: 'باقالی', wordCategory: 'foods', foolWord: 'لوبیا', hint: 'سبز' }, overrides);
}

const report = (overrides = {}) => ({ lang: 'fa', cat: 'foods', word: 'باقالی', foolWord: 'لوبیا', hint: 'سبز', reasons: ['BAD_HINT'], hide: false, ...overrides });
const storedRaw = () => JSON.parse(env.storage.get(WORD_REPORTS_KEY));

// ---------------------------------------------------------------------------------------------------------------
// What is stored
// ---------------------------------------------------------------------------------------------------------------

describe('the reports stored on this device', () => {
    it('start empty, and a report is kept with its reasons in the fixed order and a hide flag that must be exactly true', () => {
        assert.deepEqual(loadWordReports(), []);
        const kept = addWordReport(report({ reasons: ['SENSITIVE', 'OBSCURE', 'OBSCURE', 'nonsense'], hide: 'yes' }));
        assert.deepEqual(kept, report({ reasons: ['OBSCURE', 'SENSITIVE'], hide: false }));
        assert.deepEqual(loadWordReports(), [kept]);
    });

    it('refuse what cannot be a report: no word, a custom or unknown category, a bad language, a word that is too long, no object', () => {
        for (const bad of [null, undefined, 'x', 7, [], report({ word: '' }), report({ word: '   ' }), report({ word: 5 }), report({ cat: 'custom' }),
            report({ cat: 'nope' }), report({ lang: 'fa-IR' }), report({ lang: 'FA' }), report({ lang: 1 }), report({ word: 'x'.repeat(41) })]) {
            assert.equal(addWordReport(bad), null, JSON.stringify(bad));
        }
        assert.deepEqual(loadWordReports(), []);
    });

    it('keep a missing decoy or hint as empty text, and trim the texts', () => {
        const kept = addWordReport({ lang: 'en', cat: 'jobs', word: '  Pilot ', reasons: [] });
        assert.deepEqual(kept, { lang: 'en', cat: 'jobs', word: 'Pilot', foolWord: '', hint: '', reasons: [], hide: false });
    });

    it('count a word once however it is cased or spaced: the new report joins the old one and moves last', () => {
        addWordReport({ lang: 'en', cat: 'jobs', word: 'Pilot', foolWord: 'Driver', hint: 'Plane', reasons: ['OBSCURE'], hide: true });
        addWordReport({ lang: 'en', cat: 'jobs', word: 'Chef', reasons: [] });
        const joined = addWordReport({ lang: 'en', cat: 'jobs', word: ' pilot ', foolWord: 'Captain', hint: 'Wings', reasons: ['BAD_FOOL'], hide: false });
        assert.deepEqual(joined.reasons, ['OBSCURE', 'BAD_FOOL'], 'both reasons');
        assert.equal(joined.hide, true, 'it was hidden once, and stays hidden');
        assert.deepEqual([joined.foolWord, joined.hint], ['Captain', 'Wings'], 'the new decoy and hint');
        assert.deepEqual(loadWordReports().map((r) => r.word), ['Chef', 'pilot']);
    });

    it('keep only the newest hundred', () => {
        for (let i = 0; i < WORD_REPORTS_LIMIT + 5; i++) addWordReport(report({ word: `کلمه${i}` }));
        const words = loadWordReports().map((r) => r.word);
        assert.equal(words.length, WORD_REPORTS_LIMIT);
        assert.equal(words[0], 'کلمه5');
        assert.equal(words.at(-1), `کلمه${WORD_REPORTS_LIMIT + 4}`);
    });

    it('survive broken storage: not an array, not JSON, entries that are not reports (the good ones stay)', () => {
        for (const text of ['not json', '{}', '"x"', 'null', '5']) {
            env.storage.set(WORD_REPORTS_KEY, text);
            assert.deepEqual(loadWordReports(), [], text);
        }
        env.storage.set(WORD_REPORTS_KEY, JSON.stringify([report({ word: 'یک' }), { word: 'x' }, null, 4, report({ word: 'دو', cat: 'custom' }), report({ word: 'سه' })]));
        assert.deepEqual(loadWordReports().map((r) => r.word), ['یک', 'سه']);
    });

    it('can forget one word (found the way a report is: normalized), and forgetting it frees it', () => {
        addWordReport({ lang: 'en', cat: 'jobs', word: 'Pilot', hint: 'Plane', reasons: [], hide: true });
        addWordReport({ lang: 'en', cat: 'jobs', word: 'Chef', reasons: [], hide: true });
        removeWordReport(' PILOT ');
        assert.deepEqual(loadWordReports().map((r) => r.word), ['Chef']);
        assert.equal(getHiddenWordKeys().size, 1);
        removeWordReport('nobody');
        removeWordReport(undefined);
        assert.equal(loadWordReports().length, 1);
    });

    it('can be cleared, and clearing frees the hidden words', () => {
        addWordReport(report({ hide: true }));
        assert.equal(getHiddenWordKeys().size, 1);
        clearWordReports();
        assert.deepEqual(loadWordReports(), []);
        assert.equal(getHiddenWordKeys().size, 0);
    });

    it('hide only the words that were reported with "hide", by their normalized key', () => {
        addWordReport(report({ word: 'الف', hide: true }));
        addWordReport(report({ word: 'ب', hide: false }));
        assert.deepEqual([...getHiddenWordKeys()], [normalizeWord('الف')]);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// The draw
// ---------------------------------------------------------------------------------------------------------------

describe('a hidden word in the draw', () => {
    function arrange(cats) {
        gameState.players = makePlayers(5);
        Object.assign(gameState.settings, { cats, diff: ['easy', 'medium', 'hard'] });
        gameState.match.usedWordKeys = [];
        gameState.round.num = 0;
    }

    it('remembers the category of the word it drew, for the report', () => {
        arrange(['concepts']);
        startNextRound();
        assert.equal(hostSecretState.wordCategory, 'concepts');
        assert.ok(WORD_PACKS.concepts.some((w) => w.word === hostSecretState.secretWord));
    });

    it('is never drawn, over many rounds', () => {
        arrange(['concepts']);
        const hidden = WORD_PACKS.concepts.slice(0, 10).map((w) => w.word);
        hidden.forEach((word) => addWordReport(report({ cat: 'concepts', word, hide: true })));
        for (let round = 0; round < 60; round++) {
            startNextRound();
            assert.ok(!hidden.includes(hostSecretState.secretWord), hostSecretState.secretWord);
        }
    });

    it('does not empty the pool: when every word of the chosen topics is hidden, a word is still drawn', () => {
        arrange(['concepts']);
        WORD_PACKS.concepts.forEach(({ word }) => addWordReport(report({ cat: 'concepts', word, hide: true })));
        startNextRound();
        assert.ok(WORD_PACKS.concepts.some((w) => w.word === hostSecretState.secretWord));
    });

    it('leaves the custom words alone, even one that is written like a hidden built-in word', () => {
        const word = WORD_PACKS.concepts[0].word;
        addWordReport(report({ cat: 'concepts', word, hide: true }));
        env.storage.set('spy_custom_words', JSON.stringify([{ word, foolWord: 'f', hint: 'h', diff: 'medium' }]));
        arrange(['custom']);
        startNextRound();
        assert.equal(hostSecretState.secretWord, word);
        assert.equal(hostSecretState.wordCategory, 'custom');
    });
});

// ---------------------------------------------------------------------------------------------------------------
// The word and the text
// ---------------------------------------------------------------------------------------------------------------

describe('what a report says', () => {
    it('describes the word of the round: language of the match, category, decoy and hint', () => {
        giveRoundWord();
        assert.deepEqual(reportableWord(), { lang: 'fa', cat: 'foods', word: 'باقالی', foolWord: 'لوبیا', hint: 'سبز' });
    });

    it('has nothing to report for a custom word, a missing word, or a match saved before the category was kept', () => {
        giveRoundWord({ wordCategory: 'custom' });
        assert.equal(reportableWord(), null);
        giveRoundWord({ wordCategory: null });
        assert.equal(reportableWord(), null);
        giveRoundWord({ secretWord: null });
        assert.equal(reportableWord(), null);
        giveRoundWord({ wordCategory: 'unknown' });
        assert.equal(reportableWord(), null);
        for (const cat of BUILT_IN_CATEGORIES) {
            giveRoundWord({ wordCategory: cat });
            assert.ok(reportableWord(), cat);
        }
    });

    it('leaves the decoy out when the round had none of its own (it was the word itself)', () => {
        giveRoundWord({ foolWord: 'باقالی' });
        assert.equal(reportableWord().foolWord, '');
    });

    const INFO = { version: '2.3.0', build: '4a75cc04af33', lang: 'fa', date: '2026-11-30' };

    it('is a text for a file: the version, the build and the language first, then one line a word, then the same as JSON', () => {
        const list = [addWordReport(report({ reasons: ['BAD_HINT', 'OBSCURE'] })), addWordReport({ lang: 'en', cat: 'jobs', word: 'Pilot', foolWord: '', hint: '', reasons: [], hide: true })];
        const text = buildReportMessage(list, INFO);
        assert.equal(text.split('\n').slice(0, 11).join('\n'), [
            'Spy game: word report', 'version: 2.3.0', 'build: 4a75cc04af33', 'language: fa', 'date: 2026-11-30', 'reports: 2', '',
            '1) fa/foods: باقالی | decoy: لوبیا | hint: سبز | OBSCURE, BAD_HINT', '2) en/jobs: Pilot | hidden', '', '--- data ---'
        ].join('\n'));
        assert.deepEqual(JSON.parse(text.split('\n').at(-1)), list, 'the last line is the reports, for the author\'s tools');
    });

    it('leaves out the parts of the header it was not told', () => {
        assert.equal(buildReportMessage([], {}).split('\n').slice(0, 3).join('|'), 'Spy game: word report|reports: 0|');
    });

    it('names the file after the version', () => {
        assert.equal(reportFileName(INFO), 'spy-word-report-2.3.0.txt');
        assert.equal(reportFileName({}), 'spy-word-report.txt');
    });

    it('fits a link: as many reports as the length allows, and a line that says how many are left', () => {
        const many = Array.from({ length: 40 }, (_, i) => report({ word: `کلمه${i}`, reasons: ['OBSCURE'] }));
        const link = buildMailtoLink(many, INFO, FEEDBACK_EMAIL);
        assert.ok(link.startsWith(`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('Spy game: word report (v2.3.0)')}&body=`));
        assert.ok(link.length <= 1800, `${link.length} characters`);
        const body = decodeURIComponent(link.split('&body=')[1]);
        const shown = (body.match(/^\d+\) /gm) || []).length;
        assert.ok(shown >= 3 && shown < 40, `${shown} shown`);
        assert.match(body, new RegExp(`\\.\\.\\. and ${40 - shown} more \\(see the attached file\\)`));
        assert.match(body, /version: 2\.3\.0\nbuild: 4a75cc04af33/);
    });

    it('a short list goes into the link whole, and a limit nothing fits still gives a valid link', () => {
        const link = buildMailtoLink([report()], INFO, FEEDBACK_EMAIL);
        assert.doesNotMatch(decodeURIComponent(link), /more \(see/);
        assert.match(decodeURIComponent(link), /1\) fa\/foods: باقالی/);
        const tiny = buildMailtoLink([report()], INFO, FEEDBACK_EMAIL, 10);
        assert.ok(tiny.startsWith('mailto:'));
        assert.match(decodeURIComponent(tiny), /\.\.\. and 1 more/);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// After a reload
// ---------------------------------------------------------------------------------------------------------------

describe('a match saved and restored', () => {
    it('keeps the category of the word, so the report button is still on the result screen', () => {
        giveRoundWord();
        const back = restoreSecrets(JSON.parse(JSON.stringify(serializeSecrets())));
        assert.equal(back.wordCategory, 'foods');
        assert.equal(back.secretWord, 'باقالی');
    });

    it('has no category for a save from before it was kept (or a damaged one), and then nothing to report', () => {
        for (const raw of [{ secretWord: 'x' }, { secretWord: 'x', wordCategory: 7 }, { secretWord: 'x', wordCategory: null }, null, 'nope']) {
            assert.equal(restoreSecrets(raw).wordCategory, null, JSON.stringify(raw));
        }
    });
});

// ---------------------------------------------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------------------------------------------

describe('the report button and window', () => {
    it('the button is hidden with no word to report, says "report" for a built-in word and "reported" afterwards', () => {
        renderReportButton();
        assert.equal(shown('btn-report-word'), false);
        giveRoundWord();
        renderReportButton();
        assert.equal(shown('btn-report-word'), true);
        assert.equal(env.el('btn-report-word').textContent, t('report.open'));
        addWordReport(report());
        renderReportButton();
        assert.equal(env.el('btn-report-word').textContent, t('report.done'));
        giveRoundWord({ wordCategory: 'custom' });
        renderReportButton();
        assert.equal(shown('btn-report-word'), false);
    });

    it('opens with the word, an empty form and no question, and does nothing without a word', () => {
        openReportModal();
        assert.deepEqual(actions, []);
        giveRoundWord();
        reasonBoxes[0].checked = true;
        openReportModal();
        assert.deepEqual(actions, [{ type: 'OPEN_MODAL', payload: 'report-modal' }]);
        assert.ok(env.el('report-word-line').textContent.includes('باقالی'));
        assert.equal(reasonBoxes.every((box) => !box.checked), true, 'the ticks of the last time are gone');
        assert.equal(shown('report-form'), true);
        assert.equal(shown('report-already'), false);
        assert.equal(shown('btn-report-list'), false, 'no reports yet, no link');
        assert.equal(shown('report-confirm'), false);
    });

    it('"report" keeps the ticked reasons, closes the window and does not hide the word', () => {
        giveRoundWord();
        openReportModal();
        actions.length = 0;
        reasonBoxes.find((box) => box.value === 'BAD_HINT').checked = true;
        reasonBoxes.find((box) => box.value === 'OBSCURE').checked = true;
        click('btn-report-save');
        assert.deepEqual(storedRaw(), [report({ reasons: ['OBSCURE', 'BAD_HINT'], hide: false })]);
        assert.deepEqual(actions, [{ type: 'CLOSE_MODAL', payload: 'report-modal' }]);
        assert.deepEqual(toasts(), [t('report.saved')]);
        assert.equal(getHiddenWordKeys().size, 0);
        assert.equal(env.el('btn-report-word').textContent, t('report.done'));
    });

    it('"report and hide it" asks first, and nothing is stored until the answer is yes', () => {
        giveRoundWord();
        openReportModal();
        actions.length = 0;
        click('btn-report-hide');
        assert.equal(shown('report-confirm'), true);
        assert.equal(shown('report-actions'), false, 'the two choices wait while the question is on');
        assert.equal(env.el('report-confirm-text').textContent, t('report.confirm.hide', { word: 'باقالی' }));
        assert.equal(env.el('btn-report-confirm-no').focused, true, 'the safe answer has the focus');
        assert.equal(env.storage.get(WORD_REPORTS_KEY), undefined);
        assert.deepEqual(actions, []);
    });

    it('answering no goes back to the choices and stores nothing', () => {
        giveRoundWord();
        openReportModal();
        click('btn-report-hide');
        click('btn-report-confirm-no');
        assert.equal(shown('report-confirm'), false);
        assert.equal(shown('report-actions'), true);
        assert.equal(env.storage.get(WORD_REPORTS_KEY), undefined);
        assert.equal(getHiddenWordKeys().size, 0);
    });

    it('answering yes stores the report as hidden and closes the window', () => {
        giveRoundWord();
        openReportModal();
        actions.length = 0;
        click('btn-report-hide');
        click('btn-report-confirm-yes');
        assert.deepEqual(storedRaw(), [report({ reasons: [], hide: true })]);
        assert.deepEqual(actions, [{ type: 'CLOSE_MODAL', payload: 'report-modal' }]);
        assert.deepEqual(toasts(), [t('report.savedHidden')]);
        assert.deepEqual([...getHiddenWordKeys()], [normalizeWord('باقالی')]);
    });

    it('an answer with no question open (a stray click) changes nothing', () => {
        giveRoundWord();
        openReportModal();
        click('btn-report-confirm-yes');
        assert.equal(env.storage.get(WORD_REPORTS_KEY), undefined);
        assert.deepEqual(actions, [{ type: 'OPEN_MODAL', payload: 'report-modal' }]);
    });

    it('an already reported word shows "reported" and the link to the list, not the form', () => {
        giveRoundWord();
        addWordReport(report());
        openReportModal();
        assert.equal(shown('report-form'), false);
        assert.equal(shown('report-already'), true);
        assert.equal(shown('btn-report-list'), true);
        assert.equal(env.el('btn-report-list').textContent, t('report.listLink', { n: formatNumber(1) }));
    });

    it('the link closes this window, opens the custom-words window and unfolds the list', () => {
        giveRoundWord();
        addWordReport(report());
        openReportModal();
        actions.length = 0;
        click('btn-report-list');
        assert.deepEqual(actions, [{ type: 'CLOSE_MODAL', payload: 'report-modal' }, { type: 'OPEN_MODAL', payload: 'custom-words-modal' }]);
        assert.equal(shown('reported-words-body'), true);
    });

    it('"close" closes the window and drops an open question', () => {
        giveRoundWord();
        openReportModal();
        click('btn-report-hide');
        actions.length = 0;
        click('btn-report-close');
        assert.deepEqual(actions, [{ type: 'CLOSE_MODAL', payload: 'report-modal' }]);
        assert.equal(shown('report-confirm'), false);
        assert.equal(shown('report-actions'), true);
    });

    it('says so when the reports cannot be stored, and keeps the window open', () => {
        giveRoundWord();
        openReportModal();
        actions.length = 0;
        const realSetItem = localStorage.setItem;
        localStorage.setItem = () => { throw new Error('quota'); };
        try { click('btn-report-save'); } finally { localStorage.setItem = realSetItem; }
        assert.deepEqual(toasts(), [t('report.failed')]);
        assert.deepEqual(actions, []);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------------------------------

describe('the list of reports in the custom-words window', () => {
    const rows = () => env.el('reported-words-list').children;
    const binOf = (row) => row.children[1];

    it('is not there without reports, and folded when there are some', () => {
        renderReportedList(false);
        assert.equal(shown('reported-words'), false);
        addWordReport(report());
        renderReportedList(false);
        assert.equal(shown('reported-words'), true);
        assert.equal(shown('reported-words-body'), false, 'folded');
        assert.equal(env.el('reported-words-summary').textContent, `▸ ${t('report.listTitle', { n: formatNumber(1) })}`);
        assert.equal(env.el('reported-words-summary').attrs['aria-expanded'], 'false');
        assert.equal(env.el('btn-report-copy-email').textContent, `${FEEDBACK_EMAIL} 📋`);
    });

    it('the header folds and unfolds it, and says so to a screen reader', () => {
        addWordReport(report());
        renderReportedList(false);
        click('reported-words-summary');
        assert.equal(shown('reported-words-body'), true);
        assert.equal(env.el('reported-words-summary').attrs['aria-expanded'], 'true');
        assert.ok(env.el('reported-words-summary').textContent.startsWith('▾'));
        click('reported-words-summary');
        assert.equal(shown('reported-words-body'), false);
    });

    it('keeps its fold while a report is removed, and folds again when the window is opened anew', () => {
        addWordReport(report({ word: 'اول' }));
        addWordReport(report({ word: 'دوم' }));
        renderReportedList(true);
        binOf(rows()[0]).listeners.click[0]();
        assert.equal(shown('reported-words-body'), true, 'still open after a removal');
        renderReportedList(false);
        assert.equal(shown('reported-words-body'), false, 'folded on a fresh opening');
    });

    it('has a row for each report with its reasons, and "hidden" for a word that was hidden', () => {
        addWordReport(report({ word: 'اول', reasons: ['OBSCURE', 'SENSITIVE'], hide: true }));
        addWordReport(report({ word: 'دوم', reasons: [] }));
        renderReportedList();
        assert.equal(rows().length, 2);
        assert.ok(rows()[0].children[0].innerHTML.includes('اول'));
        assert.ok(rows()[0].children[0].innerHTML.includes(t('report.hiddenTag')));
        assert.ok(rows()[0].children[0].innerHTML.includes(t('report.reason.obscure')));
        assert.ok(rows()[1].children[0].innerHTML.includes('دوم'));
        assert.ok(!rows()[1].children[0].innerHTML.includes('('), 'no reasons, no brackets');
    });

    it('writes a word as text, never as markup', () => {
        addWordReport(report({ word: '<b>x</b>' }));
        renderReportedList();
        assert.ok(!rows()[0].children[0].innerHTML.includes('<b>'));
    });

    it('a bin removes that report and brings its word back (no question: the word can be reported again)', () => {
        giveRoundWord();
        addWordReport(report({ hide: true }));
        addWordReport(report({ word: 'دیگر' }));
        renderReportedList();
        binOf(rows()[0]).listeners.click[0]();
        assert.deepEqual(loadWordReports().map((r) => r.word), ['دیگر']);
        assert.equal(getHiddenWordKeys().size, 0);
        assert.equal(rows().length, 1);
        assert.equal(env.el('btn-report-word').textContent, t('report.open'));
    });

    it('removing the last report hides the whole section', () => {
        addWordReport(report());
        renderReportedList();
        binOf(rows()[0]).listeners.click[0]();
        assert.equal(shown('reported-words'), false);
    });

    it('"delete all" asks first: no changes nothing, yes clears the reports and frees the hidden words', () => {
        giveRoundWord();
        addWordReport(report({ hide: true }));
        addWordReport(report({ word: 'دیگر' }));
        renderReportedList(true);
        click('btn-report-clear');
        assert.equal(shown('reported-confirm'), true);
        assert.equal(shown('reported-actions'), false, 'the send buttons wait while the question is on');
        assert.equal(shown('btn-report-clear'), false);
        assert.equal(env.el('reported-confirm-text').textContent, t('report.confirm.clear', { word: '' }));
        assert.equal(env.el('btn-reported-confirm-no').focused, true, 'the safe answer has the focus');
        assert.equal(loadWordReports().length, 2, 'not yet');
        click('btn-reported-confirm-no');
        assert.equal(loadWordReports().length, 2, 'no keeps them');
        assert.equal(shown('reported-confirm'), false);
        assert.equal(shown('btn-report-clear'), true);
        click('btn-report-clear');
        click('btn-reported-confirm-yes');
        assert.deepEqual(loadWordReports(), []);
        assert.equal(getHiddenWordKeys().size, 0);
        assert.equal(shown('reported-words'), false);
        assert.ok(toasts().includes(t('report.cleared')));
        assert.equal(env.el('btn-report-word').textContent, t('report.open'));
    });

    it('an answer with no question open (a stray click) deletes nothing', () => {
        addWordReport(report());
        renderReportedList();
        click('btn-reported-confirm-yes');
        assert.equal(loadWordReports().length, 1);
    });
});

describe('sending the reports', () => {
    /** Run `run` with a fake share sheet and clipboard, and with the links and downloads the page would make recorded. */
    async function withPhone(patch, run) {
        const before = { share: navigator.share, canShare: navigator.canShare, clipboard: navigator.clipboard };
        const links = [];
        const realCreate = document.createElement;
        const realBody = document.body;
        document.body = { appendChild() {}, removeChild() {} };
        document.createElement = (tag) => {
            const element = realCreate(tag);
            if (tag === 'a') element.click = () => links.push({ href: element.href, download: element.download, target: element.target, rel: element.rel });
            return element;
        };
        Object.assign(navigator, { share: undefined, canShare: undefined, clipboard: undefined }, patch);
        try { await run(links); } finally {
            Object.assign(navigator, before);
            document.createElement = realCreate;
            document.body = realBody;
        }
    }

    it('the report info says what the author needs: version, build, language and day (a source checkout says dev)', () => {
        const info = reportInfo();
        assert.deepEqual(Object.keys(info), ['version', 'build', 'lang', 'date']);
        assert.equal(info.version, 'dev');
        assert.equal(info.build, 'dev');
        assert.equal(info.lang, 'fa');
        assert.match(info.date, /^\d{4}-\d{2}-\d{2}$/);
    });

    it('email: with a share sheet that takes files, the whole report goes as a text file and nothing else happens', async () => {
        addWordReport(report());
        const shared = [];
        await withPhone({ canShare: () => true, share: async (data) => { shared.push(data); } }, async (links) => {
            await sendReportsByEmail();
            assert.deepEqual(links, []);
        });
        assert.equal(shared.length, 1);
        const [file] = shared[0].files;
        assert.equal(file.name, 'spy-word-report-dev.txt');
        assert.equal(file.type, 'text/plain');
        const text = await file.text();
        assert.ok(text.startsWith('Spy game: word report\nversion: dev\nbuild: dev\nlanguage: fa'));
        assert.ok(text.includes('1) fa/foods: باقالی'));
        assert.equal(shared[0].title, 'Spy game: word report (vdev)');
        assert.deepEqual(toasts(), []);
    });

    it('email: when the player closes the share sheet, nothing more is done', async () => {
        addWordReport(report());
        await withPhone({ canShare: () => true, share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); } }, async (links) => {
            await sendReportsByEmail();
            assert.deepEqual(links, []);
        });
        assert.deepEqual(toasts(), []);
    });

    it('email: with no file sharing (or when it fails) the file is saved and a mail app opens, addressed to the author', async () => {
        addWordReport(report());
        for (const patch of [{}, { canShare: () => false, share: async () => {} }, { canShare: () => true, share: async () => { throw new Error('broken'); } }]) {
            env.logs.toasts = undefined;
            await withPhone(patch, async (links) => {
                await sendReportsByEmail();
                assert.equal(links.length, 2);
                assert.equal(links[0].download, 'spy-word-report-dev.txt');
                assert.ok(links[1].href.startsWith(`mailto:${FEEDBACK_EMAIL}?subject=`));
                assert.ok(decodeURIComponent(links[1].href).includes('1) fa/foods: باقالی'));
            });
        }
        assert.ok(toasts().every((text) => text === t('report.fileSaved')));
    });

    it('instagram: copies the text, says so, and opens the author\'s page in a new tab', async () => {
        addWordReport(report());
        const copied = [];
        await withPhone({ clipboard: { writeText: async (text) => { copied.push(text); } } }, async (links) => {
            await sendReportsByInstagram();
            assert.equal(links.length, 1);
            assert.equal(links[0].href, FEEDBACK_INSTAGRAM_URL);
            assert.equal(links[0].target, '_blank');
            assert.equal(links[0].rel, 'noopener noreferrer');
        });
        assert.equal(copied.length, 1);
        assert.ok(copied[0].includes('1) fa/foods: باقالی'));
        assert.deepEqual(toasts(), [t('report.copiedInsta')]);
    });

    it('instagram: when nothing could be copied it says so, and still opens the page', async () => {
        addWordReport(report());
        await withPhone({ clipboard: { writeText: async () => { throw new Error('denied'); } } }, async (links) => {
            await sendReportsByInstagram();
            assert.equal(links.length, 1);
        });
        assert.deepEqual(toasts(), [t('report.copyFailed')]);
    });

    it('with no reports there is nothing to send', async () => {
        await withPhone({ canShare: () => true, share: async () => { throw new Error('must not be called'); } }, async (links) => {
            await sendReportsByEmail();
            await sendReportsByInstagram();
            assert.deepEqual(links, []);
        });
        assert.deepEqual(toasts(), []);
    });

    it('the address can be copied from the list', async () => {
        const copied = [];
        await withPhone({ clipboard: { writeText: async (text) => { copied.push(text); } } }, async () => {
            await env.el('btn-report-copy-email').onclick();
        });
        assert.deepEqual(copied, [FEEDBACK_EMAIL]);
        assert.deepEqual(toasts(), [t('report.addressCopied')]);
    });
});

// ---------------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------------

describe('the page', () => {
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

    it('has the quiet, hidden button on the result screen and the window with its parts', () => {
        assert.match(html, /<button type="button" id="btn-report-word" class="btn btn-quiet btn-sm hidden"/);
        assert.match(html, /<div id="report-modal" class="modal-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="report-title">/);
        for (const id of ['report-form', 'report-reasons', 'report-actions', 'btn-report-save', 'btn-report-hide', 'report-confirm', 'btn-report-confirm-yes',
            'btn-report-confirm-no', 'btn-report-list', 'btn-report-close']) {
            assert.ok(html.includes(`id="${id}"`), id);
        }
        assert.equal((html.match(/<input type="checkbox" value="[A-Z_]+"> <span data-i18n="report\.reason\./g) || []).length, WORD_REPORT_REASONS.length);
        for (const code of WORD_REPORT_REASONS) assert.ok(html.includes(`value="${code}"`), code);
    });

    it('has the list in the custom-words window as a folded section driven by a button (not a second kind of <details>)', () => {
        const modal = html.slice(html.indexOf('<div id="custom-words-modal"'));
        assert.match(modal, /<div id="reported-words" class="mt-14 hidden">/);
        assert.match(modal, /<button type="button" id="reported-words-summary" class="btn btn-quiet btn-sm u-bold" aria-expanded="false" aria-controls="reported-words-body">/);
        assert.match(modal, /<div id="reported-words-body" class="hidden">/);
        for (const id of ['reported-words-list', 'btn-report-email', 'btn-report-insta', 'btn-report-copy-email', 'btn-report-clear', 'reported-confirm', 'btn-reported-confirm-yes', 'btn-reported-confirm-no']) {
            assert.ok(modal.includes(`id="${id}"`), id);
        }
        assert.ok(!html.slice(html.indexOf('id="reported-words"')).includes('<details'), 'no <details> after it');
    });

    it('is wired: the result screen draws the button and the bindings connect the window', () => {
        assert.match(readFileSync(new URL('../../js/ui/render.js', import.meta.url), 'utf8'), /renderRoundResult\(\);\s*renderReportButton\(\);/);
        const bindings = readFileSync(new URL('../../js/ui/bindings.js', import.meta.url), 'utf8');
        assert.match(bindings, /bindReportModal\(\);/);
        assert.match(bindings, /renderReportedList\(false\);\s*dispatch\(\{type: 'OPEN_MODAL', payload: 'custom-words-modal'\}\);/, 'opening the custom-words window draws the list, folded');
    });
});
