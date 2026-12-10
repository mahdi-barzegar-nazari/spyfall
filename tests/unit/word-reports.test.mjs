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
const { WORD_REPORTS_KEY, WORD_REPORTS_LIMIT, addWordReport, clearWordReports, getHiddenWordKeys, loadWordReports } = await import('../../js/core/storage.js');
const { buildReportMessage, reportableWord } = await import('../../js/game/wordReports.js');
const { startNextRound } = await import('../../js/game/rounds.js');
const { restoreSecrets, serializeSecrets } = await import('../../js/core/state.js');
const { bindReportModal, openReportModal, renderReportButton, sendReports } = await import('../../js/ui/reportModal.js');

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
    for (const id of ['btn-report-word', 'report-form', 'report-already', 'report-saved', 'report-actions', 'report-confirm']) withToggle(id);
    for (const id of ['report-saved-count', 'report-word-line', 'report-confirm-text']) env.el(id);
    env.el('btn-report-confirm-no').focus = () => { env.el('btn-report-confirm-no').focused = true; };
    for (const id of ['btn-report-save', 'btn-report-hide', 'btn-report-confirm-yes', 'btn-report-send', 'btn-report-clear', 'btn-report-close']) env.el(id);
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

    it('is a short text, one line a word, in the same shape whatever language the player uses', () => {
        const list = [addWordReport(report({ reasons: ['BAD_HINT', 'OBSCURE'] })), addWordReport({ lang: 'en', cat: 'jobs', word: 'Pilot', foolWord: '', hint: '', reasons: [], hide: true })];
        assert.equal(buildReportMessage(list), 'Spy game: word report\n1) fa/foods: باقالی | decoy: لوبیا | hint: سبز | OBSCURE, BAD_HINT\n2) en/jobs: Pilot');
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
        assert.equal(shown('report-saved'), false);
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

    it('an already reported word shows "reported" and the saved reports, not the form', () => {
        giveRoundWord();
        addWordReport(report());
        openReportModal();
        assert.equal(shown('report-form'), false);
        assert.equal(shown('report-already'), true);
        assert.equal(shown('report-saved'), true);
        assert.equal(env.el('report-saved-count').textContent, t('report.stored', { n: formatNumber(1) }));
    });

    it('deleting the reports asks first too; yes frees the hidden words and brings the form back', () => {
        giveRoundWord();
        addWordReport(report({ hide: true }));
        openReportModal();
        click('btn-report-clear');
        assert.equal(env.el('report-confirm-text').textContent, t('report.confirm.clear', { word: 'باقالی' }));
        assert.equal(loadWordReports().length, 1, 'not yet');
        click('btn-report-confirm-no');
        assert.equal(loadWordReports().length, 1, 'no keeps them');
        click('btn-report-clear');
        click('btn-report-confirm-yes');
        assert.deepEqual(loadWordReports(), []);
        assert.equal(getHiddenWordKeys().size, 0);
        assert.equal(shown('report-form'), true, 'the word can be reported again');
        assert.equal(shown('report-saved'), false);
        assert.equal(env.el('btn-report-word').textContent, t('report.open'));
        assert.ok(toasts().includes(t('report.cleared')));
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

describe('sending the reports', () => {
    async function withNavigator(patch, run) {
        const before = { share: navigator.share, clipboard: navigator.clipboard };
        Object.assign(navigator, { share: undefined, clipboard: undefined }, patch);
        try { await run(); } finally { Object.assign(navigator, before); }
    }

    it('opens the share sheet with the text when the phone has one', async () => {
        addWordReport(report());
        const shared = [];
        await withNavigator({ share: async (data) => { shared.push(data); } }, () => sendReports());
        assert.deepEqual(shared, [{ text: buildReportMessage(loadWordReports()) }]);
        assert.deepEqual(toasts(), []);
    });

    it('does nothing more when the player closes the share sheet', async () => {
        addWordReport(report());
        const copied = [];
        await withNavigator({
            share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); },
            clipboard: { writeText: async (text) => { copied.push(text); } }
        }, () => sendReports());
        assert.deepEqual(copied, []);
        assert.deepEqual(toasts(), []);
    });

    it('copies the text instead when there is no share sheet, or it fails', async () => {
        addWordReport(report());
        const copied = [];
        const clipboard = { writeText: async (text) => { copied.push(text); } };
        await withNavigator({ clipboard }, () => sendReports());
        await withNavigator({ share: async () => { throw new Error('broken'); }, clipboard }, () => sendReports());
        assert.deepEqual(copied, [buildReportMessage(loadWordReports()), buildReportMessage(loadWordReports())]);
        assert.deepEqual(toasts(), [t('report.copied'), t('report.copied')]);
    });

    it('tells the player when nothing could be copied, and sends nothing when there are no reports', async () => {
        await withNavigator({}, () => sendReports());
        assert.deepEqual(toasts(), []);
        addWordReport(report());
        await withNavigator({ clipboard: { writeText: async () => { throw new Error('denied'); } } }, () => sendReports());
        assert.deepEqual(toasts(), [t('report.copyFailed')]);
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
            'btn-report-confirm-no', 'report-saved', 'btn-report-send', 'btn-report-clear', 'btn-report-close']) {
            assert.ok(html.includes(`id="${id}"`), id);
        }
        assert.equal((html.match(/<input type="checkbox" value="[A-Z_]+"> <span data-i18n="report\.reason\./g) || []).length, WORD_REPORT_REASONS.length);
        for (const code of WORD_REPORT_REASONS) assert.ok(html.includes(`value="${code}"`), code);
    });

    it('is wired: the result screen draws the button and the bindings connect the window', () => {
        assert.match(readFileSync(new URL('../../js/ui/render.js', import.meta.url), 'utf8'), /renderRoundResult\(\);\s*renderReportButton\(\);/);
        assert.match(readFileSync(new URL('../../js/ui/bindings.js', import.meta.url), 'utf8'), /bindReportModal\(\);/);
    });
});
