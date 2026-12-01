# App

The browser app in `app/` is a PWA written in TypeScript without a UI framework. esbuild bundles it into `dist/app.js`; the coach, game, bot and rating logic come from `src/`. All UI text is Vietnamese, and normal play never shows a FEN, a UCI move or a square name: moves appear in Vietnamese notation and pieces are highlighted on the board.

## Commands

| Command | What it does |
| --- | --- |
| `npm run build:app` | Builds `dist/` for static hosting. Copies the engine from `PIKAFISH_WASM_DIR` (default `demo/engine`, see the README's Engine section). |
| `npm run serve:app` | Serves `dist/` with COOP/COEP on port 8772, at `/` and under `/xiangqi-coach/`. |
| `npm run check:app` | Headless Chrome at 375x812: plays a full Learn game against level 1, a short Rated game, opens the review, solves a puzzle after one deliberate wrong move, completes a lesson step, opens Progress and checks the chart, leaves a running Rated game and checks it is saved as a resignation, reloads offline (engine and puzzle list), and fails on any FEN, UCI or square name in visible text or when the bottom bar does not fit. Starts `app/serve.py` itself when nothing answers on port 8772. `APP_SCREENSHOTS_DIR=dir` saves screenshots. |
| `node app/tools/render-icons.mjs` | Renders `app/icons/icon.svg` to the PNG icons after a change to the SVG. |

`dist/` works under any base path because every URL is relative and routes are hash routes (`#/review/<id>`).

## Structure

| Path | Role |
| --- | --- |
| `app/main.ts` | Entry: the shell (header, page area, bottom nav), the `PAGES` list, router start, early engine load. |
| `app/router.ts` | Hash router and the `Page` interface. |
| `app/pages/*-page.ts` | One module per page: home, play, puzzles, lessons, progress, review, history, settings. |
| `app/board/board-view.ts` | The shared SVG board. |
| `app/board/game-helpers.ts` | Check square and Vietnamese move list of a `Game`. |
| `app/engine/engine-service.ts` | The one ffish rules oracle and one Pikafish WASM engine, with load status for the loading screen. |
| `app/engine/cached-uci-engine.ts` | `UciEngine` with an LRU of search results (see Engine below). |
| `app/play/play-session.ts` | The game against the bot: turn loop, Learn-mode coaching, end, rating, saving. |
| `app/play/learn-coach.ts` | Learn-mode rules (when the coach stops, what it asks, which squares it highlights) and `LEARN_SEARCH`. |
| `app/puzzles/` | Puzzle rules (`puzzle-run.ts`: move check, scoring, statuses, next suggestion, wrong-move feedback), hints and labels (`puzzle-hints.ts`), the solver view. |
| `app/lessons/` | Lesson rules (`lesson-steps.ts`: item order, move matching, statuses) and the lesson player view. |
| `app/progress/` | Weekly habit grouping and the SVG rating chart. |
| `app/content/content-data.ts` | Fetches and validates `data/puzzles.json` and `data/lessons.json`. |
| `app/engine/start-timeout.ts` | The 45 s engine start deadline. |
| `app/storage/database.ts` | IndexedDB: rating, rating history, games, puzzle attempts, lesson progress, settings, export and import. |
| `app/storage/storage-schema.ts` | Stored types and the backup file validation. |
| `app/ui/` | DOM helper, Vietnamese labels, the engine loading screen. |
| `app/sw.js` | Service worker: COOP/COEP headers and offline caches. |

## Adding a page

1. Write `app/pages/puzzles-page.ts` exporting a `Page`:

   ```ts
   export const puzzlesPage: Page = {
     route: 'puzzles',                                      // #/puzzles, params after it: #/puzzles/<id>
     title: 'Bài tập',
     nav: { label: 'Bài tập', icon: '✦', order: 20 },       // omit to keep it out of the bottom bar
     async render(root, { params, signal }) {
       const { oracle, engine } = await requireEngine(root, signal); // only if the page needs the engine
       // build the page into root; return a cleanup function if you add global listeners
     },
   };
   ```

2. Add it to `PAGES` in `app/main.ts`. Nav order today: home 0, play 10, puzzles 20, lessons 30, progress 40. Five entries fill a 375 px phone, so history and review have no entry; they set `navParent: 'progress'` and open from the Progress page (and the home page). Settings sits behind the gear in the header.
3. Link to it with `routeHash('puzzles', id)`.

`render` runs on every visit. `signal` aborts when the user leaves; stop async work then. A page can veto leaving with `setLeaveGuard(guard)` from `router.ts`: the guard runs before the next route renders, returns false to stay, or a promise to make the next page wait (Play uses it for Rated games, see below). Wrap DOM building in `h(tag, props, ...children)` from `app/ui/dom.ts`, which never parses HTML.

## Board

```ts
const board = createBoardView();
root.append(board.element);
board.setFlipped(side === 'black');
board.setPosition(fen);                        // only the placement field is read
board.setLastMove('h2e2');                     // or null
board.setCheck('e0');                          // general in check, or null
board.setHighlights(note.squares);             // CoachNote squares
board.setArrows(['b0c2']);                     // hint arrows
board.setInteractive({ legalMoves: game.legalMoves, onMove: (uci) => { /* play it, then setPosition */ } });
board.setInteractive(null);                    // read-only
```

The board never changes a game: tap a piece, tap a destination, and it calls `onMove` with a legal UCI move. Squares are UCI names in data attributes only. File numbers on both edges count from each side's right hand, as Vietnamese notation does.

## Engine

One `CachedUciEngine` serves the bot and the coach; `UciEngine` queues searches, so they never overlap. Every search starts with `ucinewgame` on one thread, so the same position and options give the same lines, and the cache returns them without searching again.

Learn mode uses that: while the player thinks, the app builds the coach sheet of the position (for the threat question). The review after the move asks for the same searches and only pays for what the prefetch missed. The review page reviews the player's moves one by one to show progress, then `reviewGame` assembles the result from cached searches. Both use `LEARN_SEARCH` (depth 10, MultiPV 4). On an M4 desktop it cost 62 ms per coach sheet on average against 208 ms for depth 12 with MultiPV 5; the reasoning is in `app/play/learn-coach.ts`.

The first visit downloads the net (about 50 MB, in 20 MB parts). The loading screen shows the progress. When the engine is still not ready 45 s after the net finished downloading, the start fails with a hint to reload or use an up-to-date Chrome, Safari or Edge: some in-app browsers download the net but block the WASM threads. The failed start's worker is terminated, so "Thử lại" starts from scratch; the button shows only in the failed state.

## Rated games

A Rated game counts once the player has made a move. Tapping "Ván mới" or leaving the Play page during such a game asks for confirmation that it counts as a loss; on confirm the game ends as the player's resignation, the rating is updated and the game is saved before the next page opens. A page reload or a closed tab mid-game is not counted: the game lives in memory only and is lost.

## Puzzles

`#/puzzles` lists the 253 puzzles of `data/puzzles/puzzles.json`, filtered by theme and difficulty, and suggests the untried puzzle whose rating is closest to the player's. `#/puzzles/<id>` is the solver: the player plays the solution's moves, the app plays the replies. A different move that mates on the spot also solves it.

- Wrong move: the move stays on the board with "Chưa phải đáp án." and, when the board shows it for sure, why: the moved piece can be taken, or a mating puzzle got a move without check. When the engine is already loaded, a depth 10 search adds the refuting reply in Vietnamese notation and draws it as an arrow. "Đi lại" takes the move back.
- Hints: the puzzle file has no hint text, so three hints come from its data, one at a time: a question about the idea (the mating pattern or the tactical theme, with the enemy general highlighted for mates), then the piece that strikes, then the move itself phrased as a question.
- Scoring: only the first try of a puzzle changes the rating, through `updateFromPuzzle` against the puzzle's rating. A solve with no wrong move and no hint is a win; a wrong move or a hint makes the try a loss, as on lichess. The try is saved the moment its outcome is known (first wrong move or hint, or a clean solve), so leaving afterwards does not undo a failure, and saved again when the line is finished. The rating history entry has `source: 'puzzle'`.
- Attribution: online puzzles show the collection name, link and license from their `source`.

## Lessons

`#/lessons` lists the 20 lessons of `data/lessons/lessons.json` by module with their status (new, in progress, done) and a button to continue. `#/lessons/<id>` plays the steps in order, then the quiz. A move step accepts any move in `accept`; when the step has a scripted `reply`, the board continues with the first accepted move and that reply, because the step text describes that line, and says so when the player found another accepted move. Wrong moves show the step's `wrong` text and the board waits for another try; the step's hint is one tap away, and after two wrong tries "Xem đáp án" draws the answer. The quiz counts items answered right on the first try without help. Progress is saved on every screen change and the lesson resumes there.

## Progress

`#/progress` shows the rating as "1234 ± 80" (the Glicko RD), the suggested bot level, an inline SVG chart of every rating update (circles for Rated games, squares for puzzles, evenly spaced in update order, last 300), the habits per ISO week from reviewed games (how many of the player's moves showed each mistake reason), puzzle and lesson totals, and the link to the game history.

## Storage

IndexedDB database `xiangqi-coach`, version 2: `meta` (`rating`, `settings`), `ratingHistory` (entries with `source: 'game' | 'puzzle'`), `games` (`StoredGame`, with the computed review kept in `review`), `puzzleAttempts` (`PuzzleAttempt`, one per try) and `lessonProgress` (`LessonProgress`, one per lesson). Version 2 added the last two stores. Settings exports everything as one JSON file (backup version 2). Import validates the file with `validateBackup`, which replays every game's moves and drops stored reviews, then replaces all data; a version 1 file imports with no puzzle attempts and no lesson progress.

## Offline and isolation

`app/sw.js` adds COOP/COEP to every same-origin response, which GitHub Pages cannot send, and caches cache-first: the shell at install, including `data/puzzles.json` and `data/lessons.json` that the build copies from `data/`, and the engine files on first fetch. Puzzles and lessons need no engine, so they work offline once the first visit has installed the worker. `index.html` reloads the page once when it is not yet cross-origin isolated. The build writes version hashes of the shell and engine files into `sw.js`, so a deploy with changed files installs a new worker that drops the old caches.
