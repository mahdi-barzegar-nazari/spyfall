/**
 * Elimination reveal and the SVG tie-breaker wheel.
 */

import { dispatch } from '../core/dispatch.js';
import { gameState } from '../core/state.js';
import { playCardFlip, playEffect } from '../platform/audio.js';
import { getRandomCryptoInt } from '../utils/random.js';
import { formatList, t, tHtml, isolate } from '../i18n/index.js';
import { WHEEL_SPIN_CURVE, WHEEL_SPIN_SECONDS, wheelTickTimes } from './wheelTicks.js';

let elimRevealTimeoutId = null;

export function showEliminationReveal(player, wasSpy, note, onDone) {
    const icon = document.getElementById('elim-icon');
    const nameEl = document.getElementById('elim-name');
    const badge = document.getElementById('elim-badge');
    const noteEl = document.getElementById('elim-note');

    nameEl.textContent = t('elim.removed', { name: isolate(player.name) });
    if (wasSpy) {
        icon.textContent = '🕵️';
        badge.className = 'role-badge role-spy';
        badge.textContent = t('elim.badge.spy');
        noteEl.textContent = note || t('elim.note.spyGuess');
    } else {
        icon.textContent = '😇';
        badge.className = 'role-badge role-citizen';
        badge.textContent = t('elim.badge.citizen');
        noteEl.textContent = note || t('elim.note.wrong');
    }

    // The role of the eliminated player is on the screen for everyone: a spy caught rises, an innocent falls.
    playEffect(wasSpy ? 'caught' : 'wrong');
    dispatch({type: 'OPEN_MODAL', payload: 'elimination-reveal'});

    const btnContinue = document.getElementById('btn-elim-continue');
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(elimRevealTimeoutId);
        btnContinue.onclick = null;
        dispatch({type: 'CLOSE_MODAL', payload: 'elimination-reveal'});
        onDone();
    };
    btnContinue.onclick = finish;
    elimRevealTimeoutId = setTimeout(finish, 3800);
}

// --- Vote-tie wheel -----------------------------------------------------
// When two (or more) suspects end up with the exact same vote count, the
// winner is still decided by a single fair crypto-random pick (same as
// before) — but now that pick is REVEALED with a spinning wheel instead
// of a silent, invisible dice roll.
function polarPoint(cx, cy, r, angleDeg) {
    const rad = (angleDeg * Math.PI) / 180;
    return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}

function pieSlicePath(cx, cy, r, a1, a2) {
    const p1 = polarPoint(cx, cy, r, a1);
    const p2 = polarPoint(cx, cy, r, a2);
    const largeArc = (a2 - a1) > 180 ? 1 : 0;
    return `M ${cx} ${cy} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z`;
}

function truncateWheelName(name, segCount) {
    const maxLen = segCount <= 2 ? 12 : (segCount <= 4 ? 9 : 6);
    if (name.length <= maxLen) return name;
    return name.slice(0, maxLen - 1) + '…';
}

const WHEEL_COLORS = ['#f43f5e', '#06b6d4', '#f59e0b', '#a855f7', '#10b981', '#3b82f6', '#ec4899', '#84cc16'];

function spinWheel(names, winnerIndex, onDone) {
    const n = names.length;
    const segAngle = 360 / n;
    const segGroup = document.getElementById('wheel-segments');
    segGroup.innerHTML = '';

    for (let i = 0; i < n; i++) {
        const a1 = i * segAngle, a2 = (i + 1) * segAngle;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pieSlicePath(150, 150, 140, a1, a2));
        path.setAttribute('fill', WHEEL_COLORS[i % WHEEL_COLORS.length]);
        path.setAttribute('fill-opacity', '0.32');
        path.setAttribute('stroke', 'rgba(255,255,255,0.4)');
        path.setAttribute('stroke-width', '1.5');
        segGroup.appendChild(path);

        const mid = a1 + segAngle / 2;
        const pt = polarPoint(150, 150, n <= 2 ? 92 : 102, mid);
        let rot = mid;
        if (rot > 90 && rot < 270) rot += 180; // keep text upright, never upside-down
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', String(pt.x));
        text.setAttribute('y', String(pt.y));
        text.setAttribute('transform', `rotate(${rot}, ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`);
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'middle');
        text.setAttribute('class', 'wheel-label');
        text.textContent = isolate(truncateWheelName(names[i], n));
        segGroup.appendChild(text);
    }

    const needle = document.getElementById('wheel-needle');
    needle.style.transition = 'none';
    needle.style.transform = 'rotate(0deg)';
    needle.getBoundingClientRect();

    const targetMid = winnerIndex * segAngle + segAngle / 2;
    const extraSpins = 4 + Math.floor(Math.random() * 2); // a few full turns for suspense
    const finalDeg = extraSpins * 360 + targetMid;

    let doneCalled = false;
    const finishSpin = () => {
        if (doneCalled) return;
        doneCalled = true;
        needle.removeEventListener('transitionend', finishSpin);
        onDone();
    };
    needle.addEventListener('transitionend', finishSpin);
    // Fallback in case transitionend doesn't fire (e.g. element hidden mid-transition)
    setTimeout(finishSpin, 4200);

    requestAnimationFrame(() => {
        needle.style.transition = `transform ${WHEEL_SPIN_SECONDS}s cubic-bezier(${WHEEL_SPIN_CURVE.join(', ')})`;
        needle.style.transform = `rotate(${finalDeg}deg)`;
        // A click each time the needle passes a slice line, timed from the same curve (ui/wheelTicks.js).
        playEffect('tick', wheelTickTimes(finalDeg, segAngle));
    });
}

let tieAnnounceTimeoutId = null;

export function runTieBreakerWheel(candidateIds, onResolved) {
    const names = candidateIds.map(id => gameState.players.find(p => p.id === id)?.name || t('common.unknownName'));
    const winnerIndex = getRandomCryptoInt(candidateIds.length);
    const winnerId = candidateIds[winnerIndex];

    const quotedNames = names.map(n => t('names.quoted', { name: isolate(n) }));
    const joinedNames = formatList(quotedNames);
    document.getElementById('tie-announce-names').innerHTML = tHtml('tie.announce', { names: joinedNames });
    document.getElementById('tie-announce-stage').classList.remove('hidden');
    document.getElementById('tie-wheel-stage').classList.add('hidden');
    document.getElementById('tie-wheel-result').textContent = '';

    playCardFlip();
    dispatch({type: 'OPEN_MODAL', payload: 'tie-breaker-modal'});

    const btnContinue = document.getElementById('btn-tie-continue');
    let advanced = false;
    const goToWheel = () => {
        if (advanced) return;
        advanced = true;
        clearTimeout(tieAnnounceTimeoutId);
        btnContinue.onclick = null;
        document.getElementById('tie-announce-stage').classList.add('hidden');
        document.getElementById('tie-wheel-stage').classList.remove('hidden');
        spinWheel(names, winnerIndex, () => {
            document.getElementById('tie-wheel-result').textContent = t('tie.winner', { name: isolate(names[winnerIndex]) });
            setTimeout(() => {
                dispatch({type: 'CLOSE_MODAL', payload: 'tie-breaker-modal'});
                onResolved(winnerId);
            }, 1600);
        });
    };
    btnContinue.onclick = goToWheel;
    tieAnnounceTimeoutId = setTimeout(goToWheel, 3800);
}
