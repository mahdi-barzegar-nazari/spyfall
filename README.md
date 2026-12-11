<div align="center">

# 🕵️ Spyfall PWA · بازی دورهمی جاسوس

**An offline-first, single-device social-deduction party game. Pass one phone around the room.**
Persian (RTL) and English (LTR) UI · zero runtime dependencies · installable on Android and iOS

[![CI](https://github.com/mahdi-barzegar-nazari/spyfall/actions/workflows/ci.yml/badge.svg)](https://github.com/mahdi-barzegar-nazari/spyfall/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/mahdi-barzegar-nazari/spyfall?style=flat-square)](./LICENSE)
[![PWA](https://img.shields.io/badge/PWA-offline--ready-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](#offline-first-and-safe-updates)
[![Vanilla JS](https://img.shields.io/badge/vanilla-ES_modules-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](#architecture)
[![Dependencies: 0](https://img.shields.io/badge/runtime_dependencies-0-brightgreen?style=flat-square)](./package.json)
[![Support](https://img.shields.io/badge/support-buy_me_a_coffee-FFDD00?style=flat-square&logo=buymeacoffee&logoColor=black)](https://www.coffeete.ir/MahdiBN)

**[▶ Play the live demo](https://jasoosbazi.vercel.app/)**

</div>

---

## Overview

Spyfall is a social-deduction game: everyone gets the same secret word except the spy, who only gets a hint. Players question each other, then vote on who the spy is. This project runs the whole game on **one phone that is handed around**, so no accounts, room codes, servers, or internet connection are needed once the page has loaded.

The game engine runs entirely in the browser with no framework. It ships as native ES modules, a service worker, and plain CSS.

## Features

- **Pass-and-play privacy.** A hand-off gate names who should hold the phone before any secret is shown, and a floating **Cover Mode** (حالت پوشش) hides the screen instantly if someone peeks.
- **Roles and modifiers.** Spies (1 to 5), Detective, Fool, known-spy networks, secret side quests, one-word rounds, a question director, sudden death, a last-chance word guess for a caught spy (optional, on by default; a correct guess pays 1 to 3 points by word difficulty), player wagers, an optional surprise round in which everyone is a spy, and a pause button for the countdown (twice per round by default; the setup changes it from 0 to 5, and 0 leaves the button out). A "Quick start" button on the welcome screen asks only how many people play and starts at once. Three ready-made styles (classic, party, competitive) set the advanced options with one tap. A new player is shown a three-step intro on the first few visits.
- **Fair tie-breaking.** Tied votes are settled by a spinning SVG wheel backed by a crypto-random pick, plus a hidden scoring tie-breaker so shared ranks are rare.
- **Crash-safe.** The match and the exact seconds left on the timer are saved to `localStorage`. Reload or background the app and you can resume.
- **Remembers your setup.** The players count, spies, timer, categories, difficulty and the other setup options of the last match you started come back the next time you open the app (the player names were already saved). A resumed match keeps its own settings.
- **Fresh words.** A secret word never comes twice in one match, and the last 300 words are remembered on the device (`localStorage` key `spy_recent_words`), so a new match does not open with last night's word. A small pool (one category with one difficulty) still gets full variety: the memory is only used while at least half of the pool has not been heard lately.
- **Shareable results.** A 9:16 scorecard image is drawn client-side on a `<canvas>`. Its footer carries a QR code that opens the game, so a friend who sees the picture can scan it and play (the code is the app's own file, `assets/qr/spyfall-qr.png`; without room or without the file the image is saved without it).
- **Round counter.** The result screen of every round says which round it was ("Round 3", in Persian the word for round and a Persian digit), also after you resume a saved match, which brings back the winner, the secret word and the score table of that screen exactly as they were, in the language of the match.
- **Word reports.** A small button under the secret word on the result screen reports a word that was odd, unfamiliar or badly hinted (optional reasons), and can hide it for good on that phone after a one-line "sure?". The reports are listed in the custom-words window, each with a bin that brings its word back, and can be sent to the author as a text file by email, or as text through Instagram.
- **Synthesised audio.** Sound cues come from the Web Audio API, so there are no audio files to download. Besides the countdown beeps, the siren and the fanfare there are short effects for the role card opening and closing, a vote taken, the countdown starting, pausing and resuming, a refused setup, saving the scorecard image, a spy caught or an innocent voted out, a round won by the spies, and a click for each slice the tie-breaker wheel passes. The mute button silences all of them.
- **1,174 Persian and 1,625 English built-in words**, each bank in 9 categories with difficulty ratings (easy, medium and hard: setup lets you play any mix of them, and the mix only narrows the built-in words: your custom words are always in the pool; the English bank is written for English, not translated from the Persian one, and comes with 28 English side quests), plus a custom word bank you can import and export as JSON (a word you add or import switches the "Custom words" topic on by itself; while the bank is empty that topic is off and dimmed).
- **Persian and English.** Persian is the default; English is one tap away on the welcome screen (see [Switch the language](#switch-the-language)). The whole interface, the scorecard image and the side quests follow the language; each language has its own word bank.
- **8 themes**, dynamic viewport sizing (`100dvh`) and safe-area padding for edge-to-edge phones. Buttons, chips, switches, cards, the language switch, the title, the play button and the scorecard image all follow the selected theme (the image in its colours and in a faint pattern of its own behind the names); only the colours that carry a meaning stay the same in every theme (green / red / amber buttons and badges, the gold, silver and bronze of the podium, the cover-mode screen, the wheel).

## Quickstart

### Just play

Open the [live demo](https://jasoosbazi.vercel.app/) and choose *Add to Home Screen* (Chrome and Edge on Android also show an install button). On iPhone and iPad, and in Firefox for Android, which have no install button, the welcome screen shows a small line that says where to find it (Share, then *Add to Home Screen*; or the menu, then *Install*). If the page is open inside another app's built-in browser on iPhone or iPad (Telegram, Instagram, Facebook and the like), where that menu usually does not exist, the line asks you to open the page in Safari first. Close it with × and it stays closed.

New to the game? Tap **How to play** (**چطور بازی کنیم؟**) under the play button on the welcome screen for a six-line summary of a round, and during the discussion tap **Question idea** (**ایده‌ی سؤال**) under the timer for a suggested question to ask each other (a new one on every press, none repeated until all have been used). The (i) buttons next to single options on the setup screen explain those options. Under the five basic fields (players, spies, categories, difficulty, timer) the options sit in four folding groups (**Roles**, **Discussion**, **Stakes and ending**, **Speed and confirmations**; in Persian «نقش‌ها», «گفتگو», «ریسک و پایان», «سرعت و تأیید»), all closed at first, and each header shows how many of its options are switched on.

### Switch the language

On the welcome screen, under the custom-word button, tap **English** (or **فارسی** to go back). The two buttons always sit in the same left-to-right order, each written in its own language, so you can find yours even when the page is in the other one. The choice is remembered on the device (`localStorage` key `spy_lang`) and applies at the next visit too. The language can only be changed outside a match: a running match keeps the language it was started in, and **Resume match** puts the app back in the language of the saved match. Persian stays the default; the browser's language is never used to guess.

### Run locally

**Prerequisites:** Node.js 22 or newer. The app itself needs nothing else; ES modules only work over `http://`, not `file://`, so use the bundled dev server.

```bash
git clone https://github.com/mahdi-barzegar-nazari/spyfall.git
cd spyfall

npm run dev            # serves the source tree at http://localhost:8080 (service worker stays inert)
npm run build          # writes the deployable site to ./dist with a stamped service worker
npm run preview        # serves ./dist to test real offline caching
```

### Develop and test

```bash
npm install            # dev tooling only: ESLint, Prettier, Playwright
npm test               # 1617 unit tests (built-in node:test, no dependencies)
npx playwright install chromium
npm run test:e2e       # real-browser tests of the production build: smoke test (incl. offline mode), language switch, the welcome screen's How to play button, the discussion screen's Question idea button, first paint, build line and its long-press reveal, round-result screen after a reload, the setup screen's folding groups and their badges, scorecard image of a 20-player match (with its QR code)
npm run lint
```

## Architecture

```text
.
├── index.html                 # semantic markup only; loads css/style.css and js/main.js
├── css/style.css              # design tokens, 8 themes, components, utility classes
├── js/
│   ├── main.js                # entry point: wires modules together in start-up order
│   ├── preinit.js             # classic <head> script: language and direction before the first paint (English users)
│   ├── app/                   # composition root: the action handler behind dispatch(), and wireApp()
│   ├── core/                  # config (rules, scoring), state, storage, phase (setPhase, commitState), dispatch port, buildInfo (stamped version and hash)
│   ├── game/                  # timer, rounds, voting, resolution and scoring, ranking, question picker
│   ├── ui/                    # rendering, setup form, wheel, podium, scorecard, event bindings
│   ├── platform/              # audio, wake lock, anti-zoom, install prompt and install hint, service worker registration
│   ├── data/                  # word banks, side quests and question ideas (one per language), help-text keys
│   ├── i18n/                  # translation core (t, language switching) and the Persian and English catalogs
│   └── utils/                 # text and random helpers (pure)
├── sw.js                      # service worker (versioned app-shell precache)
├── manifest.json              # PWA manifest
├── assets/icons/              # 192, 512 and padded maskable icons
├── assets/qr/                 # the QR code drawn on the scorecard image
├── scripts/                   # build.mjs (dist + SW and build-info stamping), serve.mjs (dev server)
├── tests/                     # unit (node:test) and e2e (Playwright)
└── .github/workflows/         # CI workflows
```

State lives in one object (`core/state.js`). Every user action becomes a `dispatch({ type, payload })` call, which mutates state, re-renders, and persists it. Modules call `dispatch` through a small port in `core/dispatch.js`; `app/wire.js` connects the real handler at start-up, so there are no import cycles (a unit test enforces it). A short walkthrough of the modules, the state model, and the known trade-offs is in [`docs/architecture.md`](./docs/architecture.md).

### Offline-first and safe updates

The service worker precaches every shipped file and serves it cache-first, so the game works with no connection. The classic risk of that strategy is users being stuck on an old version forever, so:

- `scripts/build.mjs` stamps `sw.js` with a **hash of all shipped files plus the `version` of `package.json`**. Any change, a version bump alone included, produces a new worker and a new cache; unchanged sources produce the same version.
- Precaching bypasses the HTTP cache, so a cache never mixes files from two builds.
- Old caches are deleted on activate. The app shows a toast when a new version has installed; it applies the next time the app is opened, so a game in progress is never interrupted.
- In a source checkout (`npm run dev`) the worker caches nothing, so local edits appear immediately.

### Which version is running

The welcome screen has one small, faint build line, the same in Persian and English: `v2.1.0 · 8f33eec`. It is hidden, so players never see it. **To see it, press and hold the game title** (the heading at the top of the welcome screen, not a button) for about half a second: the line appears under the credit and hides itself again after 6 seconds (pressing and holding again while it shows gives it another 6). A quick tap or a scroll does nothing. The line is the `version` of `package.json` and the first 7 characters of the build hash, the same hash `scripts/build.mjs` stamps into `sw.js` as `VERSION` (the cache is named `spyfall-shell-<hash>`). In a source checkout (`npm run dev`, nothing stamped) the line says just `dev`.

- **Where the number comes from.** `scripts/build.mjs` reads the version from `package.json` and the hash it has just computed, and writes both into `js/core/buildInfo.js` in the built site (the file in the repository keeps its `__APP_VERSION__` and `__BUILD_HASH__` placeholders, like `sw.js`). `ui/buildInfo.js` writes them with `textContent` (also while the line is hidden, so the long press has something to show); nothing is fetched. The build refuses a `package.json` version that is not a plain `x.y.z` and fails if either placeholder is missing.
- **After an update.** The number tells you which build the open app is running. When a new version has been downloaded the app shows the "new version ready" toast, but the running page keeps its old files, so the **old number stays until the app is closed and opened again**; after that it shows the new one. That is the same moment the new cache takes over.
- **How to bump it.** Edit `version` in `package.json` and add the entry to `CHANGELOG.md`. Nothing else: the version is part of the hash, so the next build gets a new hash, a new service worker and a new cache even if no other file changed, and installed apps receive the new number.

## Deployment

The production site is hosted on [Vercel](https://jasoosbazi.vercel.app/). Pushes to `main` trigger an automatic build and zero-downtime deployment.

## Roadmap

- [x] Rebalance the word bank: only 5 of 543 words are rated "hard", so that difficulty setting repeats words quickly
- [x] Self-host the Vazirmatn font (it currently loads from Google Fonts; the service worker caches it after the first online visit)
- [x] Break the `core` / `game` / `ui` import cycles around `dispatch` (events or dependency injection)
- [x] Split `ui/scorecard.js` (400 lines of canvas drawing) into layout and rendering
- [x] Move the remaining inline styles built in JS templates into CSS classes, then drop `'unsafe-inline'` from `style-src`
- [x] English UI translation, with a language switch on the welcome screen
- [x] Full English word bank (703 hand-written words: places 111, jobs 94, foods 90, objects 114, vehicles 61, animals 87, sports 72, events 74)

## Contributing

Bug reports and pull requests are welcome. See [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## Support

This is a solo, spare-time project, maintained between classes and other work. If you enjoy the game and want to help keep it going, you can [buy me a coffee ☕](https://www.coffeete.ir/MahdiBN).

## License

Released under the [MIT License](./LICENSE). This includes the word bank.

Made by [Mahdi Barzegar Nazari](https://github.com/mahdi-barzegar-nazari).
