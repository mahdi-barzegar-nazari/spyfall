/**
 * The faint pattern behind the scorecard image, one for each theme (ui/scorecard.js: SCORECARD_THEME_MOTIFS and
 * drawThemeMotif). The colours of the image follow the theme already (scorecard-colors.test.mjs); this is the second
 * thing that does, so that two images saved in two themes differ in shape too. What is pinned: every theme has its own
 * pattern, a pattern paints only the theme's own colours at a low alpha and only inside the canvas, it is the same
 * every time, the two patterns that lean to one side mirror in a left-to-right language, an unknown theme gets the
 * default pattern, and in the real export the pattern is drawn after the background and before any text.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { gameState } from '../../js/core/state.js';
import { SCORECARD_THEME_ACCENTS, SCORECARD_THEME_MOTIFS, drawThemeMotif, exportScorecardImage } from '../../js/ui/scorecard.js';
import { CANVAS_HEIGHT, CANVAS_WIDTH, computeScorecardLayout } from '../../js/ui/scorecard-layout.js';

const THEMES = Object.keys(SCORECARD_THEME_ACCENTS);
const layout = computeScorecardLayout(3, 4);
const MAX_ALPHA = 0.25;

/** A context that records every call with its arguments, and the colour and alpha of every paint call. */
function recordingContext() {
    const ops = [];
    const state = {};
    const gradient = () => ({ addColorStop() {} });
    const ctx = new Proxy(state, {
        get(obj, prop) {
            if (prop === 'measureText') return (text) => ({ width: String(text).length * 7 });
            if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
            if (prop in obj) return obj[prop];
            return (...args) => ops.push({ op: prop, args, fillStyle: obj.fillStyle, strokeStyle: obj.strokeStyle, globalAlpha: obj.globalAlpha });
        },
        set(obj, prop, value) {
            obj[prop] = value;
            return true;
        }
    });
    return { ctx, ops };
}

/** "rgba(r, g, b, a)" as { key: "r,g,b", alpha }. */
function parseRgba(color) {
    const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(color);
    assert.ok(m, `a colour written by hexWithAlpha: ${color}`);
    return { key: `${m[1]},${m[2]},${m[3]}`, alpha: Number(m[4]) };
}
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

function motifOps(theme, direction = 'rtl') {
    const { ctx, ops } = recordingContext();
    drawThemeMotif(ctx, layout, SCORECARD_THEME_ACCENTS[theme] || SCORECARD_THEME_ACCENTS.default, theme, direction);
    return ops;
}
const PAINT = new Set(['fill', 'stroke']);
const signature = (ops) => JSON.stringify(ops.map((o) => [o.op, ...o.args]));

describe('the table of patterns', () => {
    it('has one pattern for each of the eight themes, and no two themes share one', () => {
        assert.deepEqual(Object.keys(SCORECARD_THEME_MOTIFS).sort(), [...THEMES].sort());
        assert.equal(new Set(Object.values(SCORECARD_THEME_MOTIFS)).size, THEMES.length);
    });

    it('draws something for every theme', () => {
        for (const theme of THEMES) assert.ok(motifOps(theme).filter((o) => PAINT.has(o.op)).length > 0, theme);
    });
});

describe('one pattern drawn on its own', () => {
    for (const theme of THEMES) {
        it(`${theme}: stays inside the canvas (clipped to it), and leaves the context as it found it`, () => {
            const ops = motifOps(theme);
            assert.equal(ops[0].op, 'save');
            assert.equal(ops.at(-1).op, 'restore');
            assert.equal(ops.filter((o) => o.op === 'save').length, ops.filter((o) => o.op === 'restore').length);
            const clipAt = ops.findIndex((o) => o.op === 'clip');
            assert.ok(clipAt > 0 && clipAt < ops.findIndex((o) => PAINT.has(o.op)), 'the clip comes before the first paint');
            assert.deepEqual(ops[clipAt - 1], { op: 'rect', args: [0, 0, CANVAS_WIDTH, CANVAS_HEIGHT], fillStyle: undefined, strokeStyle: undefined, globalAlpha: undefined });
            for (const o of ops) for (const arg of o.args) assert.ok(Number.isFinite(arg), `${o.op} gets finite numbers`);
        });

        it(`${theme}: paints only the theme's own colours (primary, secondary, text), faintly`, () => {
            const accent = SCORECARD_THEME_ACCENTS[theme];
            const own = new Set([accent.primary, accent.secondary, accent.text].map(rgbOf));
            const painted = motifOps(theme).filter((o) => PAINT.has(o.op)).map((o) => parseRgba(o.op === 'fill' ? o.fillStyle : o.strokeStyle));
            assert.ok(painted.length > 0);
            for (const { key, alpha } of painted) {
                assert.ok(own.has(key), `${theme}: ${key} is a colour of the theme`);
                assert.ok(alpha > 0 && alpha <= MAX_ALPHA, `${theme}: alpha ${alpha} is faint (at most ${MAX_ALPHA})`);
            }
        });

        it(`${theme}: is exactly the same every time it is drawn`, () => {
            assert.equal(signature(motifOps(theme)), signature(motifOps(theme)));
        });
    }

    it('no two themes draw the same shapes', () => {
        const shapes = THEMES.map((theme) => signature(motifOps(theme)));
        assert.equal(new Set(shapes).size, THEMES.length);
    });

    it('an unknown theme name gets the pattern of the default theme', () => {
        assert.equal(signature(motifOps('no-such-theme')), signature(motifOps('default')));
    });
});

describe('the direction', () => {
    const xsOf = (ops) => ops.filter((o) => o.op === 'moveTo' || o.op === 'lineTo').map((o) => o.args[0]);

    it('blinds and waves lean to one side, so a left-to-right image mirrors them exactly', () => {
        for (const theme of THEMES.filter((name) => ['blinds', 'waves'].includes(SCORECARD_THEME_MOTIFS[name]))) {
            const rtl = motifOps(theme, 'rtl');
            const ltr = motifOps(theme, 'ltr');
            assert.equal(rtl.length, ltr.length, theme);
            assert.notEqual(signature(rtl), signature(ltr), theme);
            assert.deepEqual(xsOf(ltr), xsOf(rtl).map((x) => layout.width - x), theme);
            const ys = (ops) => ops.filter((o) => o.op === 'moveTo' || o.op === 'lineTo').map((o) => o.args[1]);
            assert.deepEqual(ys(ltr), ys(rtl), `${theme}: only x is mirrored`);
        }
    });

    it('the other patterns do not lean, so they are the same in both directions', () => {
        for (const theme of THEMES.filter((name) => !['blinds', 'waves'].includes(SCORECARD_THEME_MOTIFS[name]))) {
            assert.equal(signature(motifOps(theme, 'ltr')), signature(motifOps(theme, 'rtl')), theme);
        }
    });

    it('anything but an explicit ltr keeps the right-to-left drawing, like the columns of the list', () => {
        for (const value of [undefined, null, '', 'auto', 'RTL']) assert.equal(signature(motifOps('noir', value)), signature(motifOps('noir', 'rtl')), String(value));
    });
});

describe('in the real export', () => {
    let saved;
    beforeEach(() => {
        saved = { players: gameState.players, round: gameState.round, window: globalThis.window, document: globalThis.document };
        gameState.round = { ...gameState.round, num: 3 };
        gameState.players = ['Ali', 'Sara', 'Reza', 'Nika', 'Omid', 'Mina'].map((name, i) => ({ id: `p${i}`, name, score: 20 - i * 3, stats: { hiddenTieBreakerScore: 0 } }));
    });
    afterEach(() => {
        gameState.players = saved.players;
        gameState.round = saved.round;
        globalThis.window = saved.window;
        globalThis.document = saved.document;
    });

    function exportIn(theme) {
        const { ctx, ops } = recordingContext();
        const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,' };
        globalThis.window = { devicePixelRatio: 1 };
        globalThis.document = {
            documentElement: {},
            querySelectorAll: () => [],
            getElementById: () => canvas,
            body: { getAttribute: () => theme, appendChild() {}, removeChild() {} },
            createElement: () => ({ click() {} })
        };
        exportScorecardImage({ loadQr: () => null });
        return ops;
    }

    it('the pattern comes after the background and before the first text, so every name is painted over it', () => {
        for (const theme of THEMES) {
            const ops = exportIn(theme);
            const background = ops.findIndex((o) => o.op === 'fillRect');
            const clip = ops.findIndex((o) => o.op === 'clip');
            const firstText = ops.findIndex((o) => o.op === 'fillText');
            assert.ok(background >= 0 && background < clip && clip < firstText, `${theme}: ${background} < ${clip} < ${firstText}`);
        }
    });

    it('two themes give two images that differ in shape, not only in colour', () => {
        const shapes = THEMES.map((theme) => signature(exportIn(theme)));
        assert.equal(new Set(shapes).size, THEMES.length);
    });

    it('the theme picks the pattern: the image of a theme contains exactly the pattern of that theme', () => {
        for (const theme of THEMES) {
            const wanted = signature(motifOps(theme));
            assert.ok(signature(exportIn(theme)).includes(wanted.slice(1, -1)), theme);
        }
    });
});

describe('scorecard.js', () => {
    const source = readFileSync(new URL('../../js/ui/scorecard.js', import.meta.url), 'utf8');

    it('draws the pattern from the theme and the direction of the export, with no randomness', () => {
        assert.match(source, /drawThemeMotif\(ctx, layout, accent, themeName, direction\)/);
        assert.doesNotMatch(source, /Math\.random/);
    });
});
