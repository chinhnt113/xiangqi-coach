# Project overview

xiangqi-coach is a free, open-source xiangqi (cờ tướng) teaching app for Vietnamese players. You play against a bot, and a coach tells you why a move is good or bad, in Vietnamese, with the pieces that matter highlighted on the board. The goal is a player who can find the idea alone next time, not one who follows a suggested move.

## Audience

Players who already know the rules, roughly 1000 to 1500 on a chess Elo scale, who want to reach roughly 2000 to 2300. The app keeps its own Glicko-2 rating because no published xiangqi amateur grading maps onto chess Elo. [research-summary.md](research-summary.md) has the four skill bands and what each needs.

## Product

The target is a PWA on GitHub Pages that plays offline after the first load. Tracking issue: [#3](https://github.com/chinhnt113/xiangqi-coach/issues/3).

- Play against the bot at five or more named levels, as Red or Black, with check, mate, no-move and repetition rules.
- Learn mode: on a mistake the bot waits, the coach asks a hint question, highlights the board and offers take back, keep, or show why. Rated mode keeps the coach silent and counts the game.
- Game review: step through a game with a grade and a Vietnamese explanation per move, then the recurring habits with the question to practise.
- Puzzles (200 or more, engine-verified, tagged), guided lessons (20 or more in 6 modules), a Progress page with rating and habits per week.
- Data stays on the device (IndexedDB) with file export and import. The UI is Vietnamese and never shows FEN or UCI.

Out of scope: native apps, accounts and sync, online play against people, LLM explanations, free position analysis, Elo calibration against real players, iPhone testing, and master review of puzzle and lesson content.

## Constraints

- Free with no backend. Everything runs in the browser; lessons and puzzles ship precomputed analysis.
- GPLv3, plus the Pikafish net license, which forbids commercial use without permission (see [decisions.md](decisions.md)).
- Stack: TypeScript on Node 24, vitest, esbuild, ffish for the rules, Pikafish for the engine.
- Code, docs and commits in English; UI and coaching text in Vietnamese.
- Deploy from a `gh-pages` branch. The CLI token has no `workflow` scope, so there are no GitHub Actions.

## Status

Done on `main`: rules oracle (ffish), engine adapter for native and WASM Pikafish, five static detectors, engine verdicts on threats, the fact sheet, detector evaluation tooling, and the Vietnamese coaching layer with move and game review ([architecture.md](architecture.md)). The PWA is built on top of them ([app.md](app.md)): play against six bot levels in Learn and Rated mode, game review and history, 253 puzzles, 20 lessons, Glicko-2 rating, a Progress page with rating and habits per week, IndexedDB storage with export and import, offline play. It deploys to GitHub Pages with `scripts/deploy-gh-pages.sh`.

Next: issue #3's remaining acceptance steps (the live deploy and its check), then tuning against real games: grade thresholds, detector precision and recall, bot level ratings.

## Where things are

- [architecture.md](architecture.md): modules, data flow and the coach API the app calls.
- [app.md](app.md): the browser app: commands, structure, pages, storage, offline, deploy.
- [decisions.md](decisions.md): licensing, engine choices, thresholds and why, and the rules learned from bugs.
- [research-summary.md](research-summary.md): market check, teaching design, audience bands, engine delivery measurements.
- `README.md`: setup, engine build, labeling and evaluation commands.

The spike reports these docs were built from stay outside the repository as history; these docs are the source of truth.
