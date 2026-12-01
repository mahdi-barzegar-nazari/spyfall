/**
 * The long screens and the round buttons (cover mode, install) that float over the bottom corners of every page,
 * checked without a browser (index.html and css/style.css are read as text; how it looks was checked in a real
 * Chromium at 360x740 with 6 and 20 players, in both languages):
 *  - the main button of the role cards, the round result and the final scorecard sticks to the bottom of the screen
 *    while the list above it scrolls (`.btn-sticky`), clear above the round buttons;
 *  - the four screens whose list grows with the number of players have room under their last button, so that it is
 *    not partly under the round buttons at the end of the page; the short screens have none.
 * The setup screen has the same two things in its own way (.sticky-actions, #screen-setup): see setup-groups.test.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { closest, elements, parseHtml } from './helpers/htmlScan.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const html = readFileSync(`${ROOT}index.html`, 'utf8');
const css = readFileSync(`${ROOT}css/style.css`, 'utf8');
const all = [...elements(parseHtml(html))];
const byId = (id) => all.find((el) => el.attrs.id === id);
const classes = (el) => (el.attrs.class || '').split(/\s+/).filter(Boolean);
const buttonsOf = (screen) => [...elements(screen)].filter((el) => el.tag === 'button' && el.attrs.id);

/** The text of the first rule whose selector is exactly `selector` (comments and other rules are skipped). */
function rule(selector) {
    const match = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css);
    assert.ok(match, `${selector} has a rule`);
    return match[2];
}

// screen -> its main button, and the last button of the screen (the one the room under it is for)
const SCREENS = {
    'screen-reveal': { sticky: 'btn-start-discussion', last: 'btn-start-discussion' },
    'screen-result': { sticky: 'btn-next-round', last: 'btn-confirm-end-2' },
    'screen-leaderboard': { sticky: 'btn-export-image', last: 'btn-reset-match' }
};
const LONG_SCREENS = ['screen-reveal', 'screen-vote', 'screen-result', 'screen-leaderboard'];
const SHORT_SCREENS = ['screen-welcome', 'screen-timer', 'screen-wager', 'screen-guess'];

describe('the main button of a long screen (css/style.css: .btn-sticky)', () => {
    it('is the main button of the role cards, the round result and the final scorecard, and of no other screen', () => {
        const stuck = all.filter((el) => classes(el).includes('btn-sticky')).map((el) => el.attrs.id);
        assert.deepEqual(stuck.sort(), Object.values(SCREENS).map((s) => s.sticky).sort());
    });

    for (const [screenId, { sticky }] of Object.entries(SCREENS)) {
        it(`${sticky} is a direct child of #${screenId}, so it sticks for the whole length of the list`, () => {
            const button = byId(sticky);
            assert.ok(button, `${sticky} exists`);
            assert.equal(button.parent, byId(screenId));
            assert.ok(classes(button).includes('btn'), 'it is still a button of the app');
        });
    }

    it('sticks to the bottom of the screen', () => {
        assert.match(rule('.btn-sticky'), /position: sticky;/);
        assert.match(rule('.btn-sticky'), /bottom: /);
    });

    it('floats clear above the round buttons, which sit 16px from the bottom and are 38px or less tall', () => {
        const bottom = /bottom: calc\(max\(16px, env\(safe-area-inset-bottom\)\) \+ (\d+)px\);/.exec(rule('.btn-sticky'));
        assert.ok(bottom, 'the offset is the same safe-area offset as the round buttons, plus a clearance');
        assert.ok(16 + Number(bottom[1]) >= 16 + 38, `${bottom[1]}px of clearance`);
        assert.match(rule('.panic-btn-floating'), /position: fixed;/);
    });

    it('lies under the round buttons and the dialogs, and over the list', () => {
        const z = Number(/z-index: (\d+);/.exec(rule('.btn-sticky'))[1]);
        assert.ok(z > 1, 'over the list');
        assert.ok(z < Number(/z-index: (\d+);/.exec(rule('.panic-btn-floating'))[1]), 'under the round buttons');
    });

    it('has no bar around it and no background of its own to match the card (a fill showed as a dark rectangle on the setup screen)', () => {
        assert.doesNotMatch(rule('.btn-sticky'), /background|backdrop-filter|box-shadow/);
    });

    it('keeps a name field that gets the focus from ending up behind it (the same scroll padding as for the setup bar)', () => {
        const padding = /:root \{ scroll-padding-bottom: (\d+)px; \}/.exec(css);
        assert.ok(padding);
        const bottom = /\+ (\d+)px\);/.exec(rule('.btn-sticky'));
        assert.ok(Number(padding[1]) >= 16 + Number(bottom[1]) + 50, `${padding[1]}px`);
    });
});

describe('the room under the last button (css/style.css)', () => {
    const block = () => {
        const match = /\n((?:#screen-[a-z]+(?:, )?)+) \{([^}]*)\}/g;
        for (const m of css.matchAll(match)) if (m[1].includes('#screen-reveal')) return m;
        assert.fail('the long screens have a rule');
    };

    it('is for the four screens whose list grows with the players, and for no short screen', () => {
        const selectors = block()[1].split(', ');
        assert.deepEqual([...selectors].sort(), [...LONG_SCREENS.map((id) => `#${id}`)].sort());
        for (const id of SHORT_SCREENS) assert.ok(!selectors.includes(`#${id}`), `${id} has no extra room`);
    });

    it('is at least the height of the round buttons plus their distance from the bottom', () => {
        const padding = /padding-bottom: (\d+)px;/.exec(block()[2]);
        assert.ok(padding, 'a padding at the bottom');
        assert.ok(Number(padding[1]) >= 38 + 16, `${padding[1]}px`);
    });

    it('is under the last button of each long screen (nothing comes after the button it is for)', () => {
        const last = { 'screen-vote': 'btn-cancel-vote', ...Object.fromEntries(Object.entries(SCREENS).map(([id, s]) => [id, s.last])) };
        for (const id of LONG_SCREENS) {
            const buttons = buttonsOf(byId(id));
            assert.equal(buttons[buttons.length - 1].attrs.id, last[id], `the last button of #${id}`);
        }
    });

    it('belongs to sections of index.html that exist', () => {
        for (const id of [...LONG_SCREENS, ...SHORT_SCREENS]) {
            const section = byId(id);
            assert.ok(section && closest(section, (n) => n.tag === 'main'), `#${id} is a screen of the page`);
        }
    });
});
