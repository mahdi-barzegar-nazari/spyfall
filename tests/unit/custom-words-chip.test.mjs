/**
 * The "custom words" chip of the setup screen follows the custom word bank (ui/setup.js, ui/customWords.js):
 * adding or importing a word switches it on, an empty bank keeps it off and dimmed, a tap on it then only
 * explains why, and the "all topics" button leaves it out while the bank is empty.
 * The form is faked: each chip is an object with `checked`, as the browser would give it.
 */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { BUILT_IN_CATEGORIES, CATEGORY_IDS, DIFFICULTY_LEVELS, HINT_TYPES, defaultSetupSettings } from '../../js/core/config.js';
import { installFakeEnv } from './helpers/fakeEnv.mjs';
import { useGameHarness } from './helpers/harness.mjs';

const env = installFakeEnv();
const { applySetupSettingsToForm, refuseEmptyCustomChip, syncCustomWordsChip, toggleAllCategories } = await import('../../js/ui/setup.js');
const { addCustomWordDOM, importCustomWordsJSON, renderCustomWordsList } = await import('../../js/ui/customWords.js');
const { getCustomWords, saveCustomWords } = await import('../../js/core/storage.js');
const { t } = await import('../../js/i18n/index.js');

const TOGGLE_IDS = [
    'toggle-fool', 'toggle-detective', 'toggle-known', 'toggle-director', 'toggle-oneword', 'toggle-quests',
    'toggle-wager', 'toggle-sudden', 'toggle-limit', 'toggle-role-reveal-confirm', 'toggle-vote-confirm',
    'toggle-quick-voting', 'toggle-last-chance', 'toggle-all-spies'
];
const FIELD_IDS = ['setup-players-count', 'setup-spies-count', 'setup-timer', 'setup-max-votes', 'setup-pauses', 'setup-reveal-mode'];
const CHIP_GROUPS = [
    { name: 'setup-cat', values: CATEGORY_IDS, container: 'category-chips-container' },
    { name: 'setup-diff', values: DIFFICULTY_LEVELS, container: 'difficulty-chips-container' },
    { name: 'setup-hint', values: HINT_TYPES, container: 'hint-chips-container' }
];

/** The chips of the topic group, as the form has them (index.html: the nine built-in topics on, the custom words off). */
let chips;
/** The element each chip sits in (`.chip-item`): its classes are what the page's CSS reads. */
let wraps;

function buildForm() {
    chips = {};
    wraps = {};
    for (const { name, values, container } of CHIP_GROUPS) {
        chips[name] = values.map((value) => {
            const wrap = {
                classes: new Set(),
                classList: { toggle: (cls, on) => (on ? wrap.classes.add(cls) : wrap.classes.delete(cls)) }
            };
            const attrs = {};
            const chip = {
                name,
                value,
                checked: false,
                closest: () => wrap,
                setAttribute: (key, val) => { attrs[key] = String(val); },
                getAttribute: (key) => (key in attrs ? attrs[key] : null)
            };
            if (name === 'setup-cat') wraps[value] = wrap;
            return chip;
        });
        env.stubQuery(`input[name="${name}"]`, chips[name]);
        env.el(container).querySelectorAll = () => chips[name];
    }
    env.stubQuery('input[name="setup-cat"][value="custom"]', [chips['setup-cat'].find((chip) => chip.value === 'custom')]);
    for (const id of FIELD_IDS) env.el(id).focus = () => {};
    for (const id of TOGGLE_IDS) env.el(id);
    env.el('vote-limit-box');
    env.el('toast-container');
    // The words dialog.
    for (const id of ['cust-word', 'cust-fool', 'cust-hint', 'cust-count-label', 'custom-words-list']) env.el(id);
    applySetupSettingsToForm(defaultSetupSettings());
}

useGameHarness(env, { setup: buildForm });
after(() => env.uninstall());

const customChip = () => chips['setup-cat'].find((chip) => chip.value === 'custom');
const ticked = () => chips['setup-cat'].filter((chip) => chip.checked).map((chip) => chip.value);
const word = (text) => ({ word: text, foolWord: `${text} 2`, hint: 'hint', diff: 'medium' });

/** Type a word into the dialog and press "Add word". */
function addWordByHand(text) {
    env.el('cust-word').value = text;
    addCustomWordDOM();
}

describe('the chip with an empty word bank', () => {
    it('starts off, dimmed and marked unavailable, and the nine built-in topics stay on', () => {
        syncCustomWordsChip();
        assert.equal(customChip().checked, false);
        assert.equal(wraps.custom.classes.has('is-empty'), true);
        assert.equal(customChip().getAttribute('aria-disabled'), 'true');
        assert.equal(wraps.custom.classes.has('is-checked'), false);
        assert.deepEqual(ticked(), BUILT_IN_CATEGORIES);
    });

    it('cannot be switched on by a tap: it is undone and a toast says why', () => {
        syncCustomWordsChip();
        customChip().checked = true;
        assert.equal(refuseEmptyCustomChip(customChip()), true);
        assert.equal(customChip().checked, false);
        assert.deepEqual(env.toasts(), [t('setup.cat.customEmpty')]);
    });

    it('is switched off again when a saved setup names it but the bank has been emptied', () => {
        applySetupSettingsToForm({ ...defaultSetupSettings(), cats: ['jobs', 'custom'] });
        assert.deepEqual(ticked(), ['jobs']);
        assert.equal(wraps.custom.classes.has('is-empty'), true);
    });

    it('is left out of the "all topics" button, which still reaches "all" and "none" on the nine topics', () => {
        syncCustomWordsChip();
        toggleAllCategories();
        assert.deepEqual(ticked(), [], 'all were on, so they all go off');
        toggleAllCategories();
        assert.deepEqual(ticked(), BUILT_IN_CATEGORIES, 'the nine come back, the custom words stay off');
        assert.equal(customChip().checked, false);
    });
});

describe('the chip with words in the bank', () => {
    it('is a chip like the others: not dimmed, available, and it can be switched on', () => {
        saveCustomWords([word('Kite')]);
        syncCustomWordsChip();
        assert.equal(wraps.custom.classes.has('is-empty'), false);
        assert.equal(customChip().getAttribute('aria-disabled'), 'false');
        customChip().checked = true;
        assert.equal(refuseEmptyCustomChip(customChip()), false);
        assert.equal(customChip().checked, true);
        assert.deepEqual(env.toasts(), []);
    });

    it('stays as the person left it when nothing was added (tick is off by default)', () => {
        saveCustomWords([word('Kite')]);
        syncCustomWordsChip();
        assert.equal(customChip().checked, false, 'a person who switched it off keeps it off');
        applySetupSettingsToForm({ ...defaultSetupSettings(), cats: ['jobs', 'custom'] });
        assert.deepEqual(ticked(), ['jobs', 'custom'], 'a saved setup that names it keeps it on');
    });

    it('is part of the "all topics" button', () => {
        saveCustomWords([word('Kite')]);
        syncCustomWordsChip();
        toggleAllCategories();
        assert.deepEqual(ticked(), CATEGORY_IDS, 'the nine were on, the custom words were not: all go on');
        toggleAllCategories();
        assert.deepEqual(ticked(), [], 'all were on: all go off');
    });

    it('only the custom chip is judged: another chip being switched on or off is never refused', () => {
        const jobs = chips['setup-cat'].find((chip) => chip.value === 'jobs');
        jobs.checked = true;
        assert.equal(refuseEmptyCustomChip(jobs), false);
        customChip().checked = false;
        assert.equal(refuseEmptyCustomChip(customChip()), false, 'switching it off is always allowed');
        assert.equal(refuseEmptyCustomChip(null), false);
    });
});

describe('adding words switches the chip on by itself', () => {
    it('the first word typed in: the chip comes on and loses its dimmed look', () => {
        syncCustomWordsChip();
        addWordByHand('Kite');
        assert.deepEqual(getCustomWords().map((w) => w.word), ['Kite']);
        assert.equal(customChip().checked, true);
        assert.equal(wraps.custom.classes.has('is-checked'), true);
        assert.equal(wraps.custom.classes.has('is-empty'), false);
        assert.deepEqual(ticked(), CATEGORY_IDS);
    });

    it('a later word switches it on again after the person had switched it off', () => {
        saveCustomWords([word('Kite')]);
        syncCustomWordsChip();
        assert.equal(customChip().checked, false);
        addWordByHand('Lamp');
        assert.equal(customChip().checked, true);
    });

    it('a refused word (empty, too long, bank full) leaves the chip alone', () => {
        syncCustomWordsChip();
        addWordByHand('');
        addWordByHand('x'.repeat(31));
        assert.equal(customChip().checked, false);
        assert.equal(wraps.custom.classes.has('is-empty'), true);
        saveCustomWords(Array.from({ length: 1000 }, (_, i) => word(`w${i}`)));
        syncCustomWordsChip();
        addWordByHand('one too many');
        assert.equal(customChip().checked, false, 'the bank was full: nothing was added');
        assert.equal(getCustomWords().length, 1000);
    });

    it('an import with new words switches it on; an import with nothing new does not', () => {
        const realFileReader = globalThis.FileReader;
        globalThis.FileReader = class {
            readAsText(file) { this.onload({ target: { result: file.text } }); }
        };
        try {
            const input = (words) => ({ files: [{ size: 100, text: JSON.stringify({ version: 1, words }) }], value: 'x' });
            syncCustomWordsChip();
            importCustomWordsJSON(input([]));
            assert.equal(customChip().checked, false, 'no word in the file');
            importCustomWordsJSON(input([word('Kite'), word('Lamp')]));
            assert.deepEqual(getCustomWords().map((w) => w.word), ['Kite', 'Lamp']);
            assert.equal(customChip().checked, true);
            customChip().checked = false;
            importCustomWordsJSON(input([word('Kite')]));
            assert.equal(customChip().checked, false, 'every word was known already: nothing changed');
        } finally {
            if (realFileReader === undefined) delete globalThis.FileReader;
            else globalThis.FileReader = realFileReader;
        }
    });
});

describe('deleting the last word', () => {
    it('switches the chip off and dims it; deleting one of several does not', () => {
        saveCustomWords([word('Kite'), word('Lamp')]);
        syncCustomWordsChip({ tick: true });
        renderCustomWordsList();
        const rows = env.el('custom-words-list').children;
        const deleteButton = (row) => row.children[1];

        deleteButton(rows[0]).listeners.click[0]();
        assert.deepEqual(getCustomWords().map((w) => w.word), ['Lamp']);
        assert.equal(customChip().checked, true);
        assert.equal(wraps.custom.classes.has('is-empty'), false);

        deleteButton(env.el('custom-words-list').children[0]).listeners.click[0]();
        assert.deepEqual(getCustomWords(), []);
        assert.equal(customChip().checked, false);
        assert.equal(wraps.custom.classes.has('is-empty'), true);
        assert.equal(wraps.custom.classes.has('is-checked'), false);
    });
});

describe('the page', () => {
    it('the dimmed look is a rule in the stylesheet', async () => {
        const { readFileSync } = await import('node:fs');
        const css = readFileSync(new URL('../../css/style.css', import.meta.url), 'utf8');
        assert.match(css, /\.chip-item\.is-empty\s*\{[^}]*opacity/);
    });

    it('the custom chip is off in index.html, so a first visit starts on the nine built-in topics', async () => {
        const { readFileSync } = await import('node:fs');
        const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
        const tag = html.match(/<input[^>]*name="setup-cat"[^>]*value="custom"[^>]*>/)?.[0];
        assert.ok(tag, 'the chip exists');
        assert.equal(/\schecked\b/.test(tag), false);
    });
});
