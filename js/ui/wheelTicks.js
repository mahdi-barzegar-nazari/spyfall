/**
 * When the tie-breaker wheel clicks. The needle turns with one CSS transition, `cubic-bezier(0.22, 0.61, 0.18, 1)`
 * over 3.4 seconds (ui/wheel.js), so it is fast at first and slows to a stop. A click belongs at the moment the
 * needle passes the line between two slices, which is every `segAngle` degrees: this works out, from the same curve,
 * when that happens, so the clicks speed past and then come further and further apart, like a real wheel. Pure: no
 * DOM and no audio, so it can be checked on its own; `playEffect('tick', times)` (platform/audio.js) plays them.
 */

export const WHEEL_SPIN_SECONDS = 3.4;
export const WHEEL_SPIN_CURVE = [0.22, 0.61, 0.18, 1];

// Faster than this a row of clicks is only a buzz, and each click is a note of its own; at the start of the spin the
// needle passes a slice line every few milliseconds on a crowded wheel, so the closest ones are left out.
const MIN_GAP_SECONDS = 0.05;
// A wheel has at most 20 slices and a few turns, so far below this; it only stops a bad number from looping for long.
const MAX_CLICKS = 2000;

/** One coordinate of the cubic Bezier through (0,0) and (1,1) with the control values `a` and `b`, at parameter s. */
function bezier(s, a, b) {
    const u = 1 - s;
    return 3 * u * u * s * a + 3 * u * s * s * b + s * s * s;
}

/** The time fraction (0 to 1) at which the transition has covered `progress` (0 to 1) of the distance. */
function timeAtProgress(progress, [x1, y1, x2, y2]) {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 40; i++) {
        const mid = (low + high) / 2;
        if (bezier(mid, y1, y2) < progress) low = mid;
        else high = mid;
    }
    return bezier((low + high) / 2, x1, x2);
}

/**
 * The times, in seconds after the needle starts to turn, at which it passes a slice line on its way to `totalDeg`.
 * Ascending, all inside the spin, at least 50 ms apart; an unusable input gives no clicks.
 */
export function wheelTickTimes(totalDeg, segAngle, { seconds = WHEEL_SPIN_SECONDS, curve = WHEEL_SPIN_CURVE, minGap = MIN_GAP_SECONDS } = {}) {
    if (!(totalDeg > 0) || !(segAngle > 0) || !Number.isFinite(totalDeg) || !Number.isFinite(segAngle)) return [];
    if (totalDeg / segAngle > MAX_CLICKS) return [];
    const times = [];
    let last = -Infinity;
    for (let line = 1; line * segAngle < totalDeg; line++) {
        const time = timeAtProgress((line * segAngle) / totalDeg, curve) * seconds;
        if (time - last < minGap) continue;
        times.push(time);
        last = time;
    }
    return times;
}
