/**
 * When the tie-breaker wheel clicks (ui/wheelTicks.js, pure): one click each time the needle passes a slice line,
 * timed from the same CSS curve and duration the needle uses, so the clicks start fast and slow down with it.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { WHEEL_SPIN_CURVE, WHEEL_SPIN_SECONDS, wheelTickTimes } from '../../js/ui/wheelTicks.js';

describe('wheelTickTimes', () => {
    const slices = (n, turns = 4) => wheelTickTimes(turns * 360 + 360 / n / 2, 360 / n);

    it('uses the duration and the curve of the needle\'s transition', () => {
        assert.equal(WHEEL_SPIN_SECONDS, 3.4);
        assert.deepEqual(WHEEL_SPIN_CURVE, [0.22, 0.61, 0.18, 1]);
        const wheel = readFileSync(new URL('../../js/ui/wheel.js', import.meta.url), 'utf8');
        assert.match(wheel, /transform \$\{WHEEL_SPIN_SECONDS\}s cubic-bezier\(\$\{WHEEL_SPIN_CURVE\.join\(', '\)\}\)/, 'the transition is built from the same two constants');
        assert.doesNotMatch(wheel, /3\.4s/, 'no second copy of the duration');
    });

    it('gives ascending times inside the spin, at least 50 ms apart', () => {
        for (const n of [2, 3, 4, 5, 8, 12, 20]) {
            const times = slices(n);
            assert.ok(times.length > 0, `${n} slices`);
            for (let i = 0; i < times.length; i++) {
                assert.ok(times[i] > 0 && times[i] < WHEEL_SPIN_SECONDS, `${n} slices: ${times[i]}`);
                if (i > 0) assert.ok(times[i] - times[i - 1] >= 0.05 - 1e-9, `${n} slices: ${times[i - 1]} then ${times[i]}`);
            }
        }
    });

    it('clicks once for every slice line when the wheel is slow enough to hear each one', () => {
        // 2 slices, 4 turns and a quarter: a line every 180 degrees, so 8 lines are passed before the needle stops.
        assert.equal(slices(2).length, 8);
        assert.equal(wheelTickTimes(1000, 100).length, 9);
        assert.equal(wheelTickTimes(100, 100).length, 0, 'no line is passed before the end');
        assert.equal(wheelTickTimes(101, 100).length, 1);
    });

    it('speeds past at first and slows down: the gaps between clicks grow', () => {
        const times = slices(5);
        const gaps = times.slice(1).map((time, i) => time - times[i]);
        // The first clicks sit at the 50 ms floor (the ones closer than that are left out), so the gaps there only
        // wobble a little above it; from the middle of the spin on they grow all the way to the stop.
        for (let i = Math.floor(gaps.length / 2) + 1; i < gaps.length; i++) assert.ok(gaps[i] >= gaps[i - 1] - 1e-9, `gap ${i}: ${gaps[i - 1]} then ${gaps[i]}`);
        assert.ok(gaps.slice(-3).every((gap) => gap > 0.1), 'the last clicks are clearly separate');
        assert.ok(gaps.at(-1) > gaps[0] * 3, 'the last gap is far longer than the first');
        // The needle ends in the middle of a slice, so the last line it passes comes a little before the stop.
        assert.ok(times.at(-1) > WHEEL_SPIN_SECONDS * 0.5 && times.at(-1) < WHEEL_SPIN_SECONDS, 'the last click is in the slow end of the spin');
    });

    it('leaves out the clicks that would be a buzz on a crowded wheel, and keeps the later ones', () => {
        const crowded = slices(20, 5);
        const sparse = wheelTickTimes(5 * 360 + 9, 18, { minGap: 0 });
        assert.ok(crowded.length < sparse.length, 'some were left out');
        assert.ok(crowded.length >= 10, 'and plenty are left');
        assert.equal(crowded[0], sparse[0], 'the first click is kept');
        assert.ok(sparse.includes(crowded.at(-1)), 'every click that is kept is a real one');
    });

    it('follows the curve it is given: a linear one spaces the clicks evenly', () => {
        const times = wheelTickTimes(1000, 100, { curve: [0, 0, 1, 1], seconds: 10, minGap: 0 });
        assert.equal(times.length, 9);
        times.forEach((time, i) => assert.ok(Math.abs(time - (i + 1)) < 1e-6, `${time} vs ${i + 1}`));
    });

    it('gives no click for an input that cannot be a wheel, and never loops long', () => {
        for (const [total, seg] of [[0, 90], [-5, 90], [720, 0], [720, -1], [NaN, 90], [720, NaN], [Infinity, 90], [720, Infinity], [undefined, 90], [720, undefined], ['720', 'x'], [1e9, 1]]) {
            assert.deepEqual(wheelTickTimes(total, seg), [], `${total}, ${seg}`);
        }
    });

    it('is the same every time it is asked (no randomness)', () => {
        assert.deepEqual(slices(7), slices(7));
    });
});
