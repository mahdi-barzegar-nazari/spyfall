/**
 * Application entry point: wires every module together in the original start-up order.
 */

import { wireApp } from './app/wire.js';
import { SAVE_VERSION } from './core/state.js';
import { maybeShowIntro } from './ui/intro.js';
import { initI18n, onLangChange } from './i18n/index.js';
import { initAntiZoom } from './platform/antiZoom.js';
import { setupAudio } from './platform/audio.js';
import { initInstallPrompt } from './platform/install.js';
import { registerServiceWorker } from './platform/serviceWorker.js';
import { bindEvents } from './ui/bindings.js';
import { initBuildInfoReveal, renderBuildInfo } from './ui/buildInfo.js';
import { renderCustomWordsList } from './ui/customWords.js';
import { clearToasts } from './ui/feedback.js';
import { initHandoffGate } from './ui/handoff.js';
import { syncLangSwitch } from './ui/langSwitch.js';
import { clearQuestionIdea } from './ui/questionIdea.js';
import { renderNameInputs, restoreSavedSetup, syncCheckboxChipVisuals, syncCustomWordsChip, updateSetupLimitHints } from './ui/setup.js';
import { refreshSetupGroupBadges } from './ui/setupGroups.js';
import { refreshSetupPresets } from './ui/setupPresets.js';
import { initTheme } from './ui/theme.js';

/** Initial render and saved-game detection. */
function start() {
    syncLangSwitch();

    renderBuildInfo();

    initBuildInfoReveal();

    // The setup of the last match goes into the form first: the number of name inputs follows its player count.
    restoreSavedSetup();

    renderNameInputs();

    updateSetupLimitHints();

    // The badges of the setup groups: right for the restored setup, or for the defaults when nothing was saved.
    refreshSetupGroupBadges();
    refreshSetupPresets();

    renderCustomWordsList();

    // With no custom words the chip is off and dimmed (also when nothing was restored).
    syncCustomWordsChip();

    syncCheckboxChipVisuals('category-chips-container', 'chip-item');

    syncCheckboxChipVisuals('difficulty-chips-container', 'chip-item');

    syncCheckboxChipVisuals('hint-chips-container', 'hint-chip');

    initHandoffGate();

    try {
        const rawCombined = localStorage.getItem('spy_full_state_master');
        if (rawCombined) {
            const parsed = JSON.parse(rawCombined);
            if (
                parsed &&
                parsed.version === SAVE_VERSION &&
                parsed.state &&
                Array.isArray(parsed.state.players) &&
                parsed.state.players.length > 0
            ) {
                document.getElementById('recovery-banner').classList.remove('hidden');
            }
        }
    } catch(e){}

    // A person who looks new gets the "game in 3 steps" dialog (it does nothing for anyone who has played here).
    maybeShowIntro();
}

/**
 * What JS writes into the page once, and so does not follow the static translator by itself: the pressed
 * state of the language switch, the default names (and the names' placeholders and labels), the limit
 * hints, the custom-word count and list, any toast still on screen, and the question idea of the discussion
 * screen (cleared: it was drawn from the other language's bank), and the "N on" badges of the setup groups (their
 * wording and digits are the language's). Redo them when the language
 * changes: after a click on the switch, and when a saved match is restored in the language it was started
 * in. Texts built when something opens (the info modals, the role card) need nothing here.
 */
function refreshLanguageDependentUi() {
    syncLangSwitch();
    clearToasts();
    updateSetupLimitHints();
    refreshSetupGroupBadges();
    refreshSetupPresets();
    renderNameInputs(false, true);
    renderCustomWordsList();
    clearQuestionIdea();
}

initI18n();
onLangChange(refreshLanguageDependentUi);
wireApp();
initAntiZoom();
setupAudio();
initTheme();
bindEvents();
initInstallPrompt();
start();
registerServiceWorker();
