# App

The browser app in `app/` is a PWA written in TypeScript without a UI framework. esbuild bundles it into `dist/app.js`; the coach, game, bot and rating logic come from `src/`. All UI text is Vietnamese, and normal play never shows a FEN, a UCI move or a square name: moves appear in Vietnamese notation and pieces are highlighted on the board.

## Commands

| Command | What it does |
| --- | --- |
| `npm run build:app` | Builds `dist/` for static hosting. Copies the engine from `PIKAFISH_WASM_DIR` (default `demo/engine`, see the README's Engine section). |
| `npm run serve:app` | Serves `dist/` with COOP/COEP on port 8772, at `/` and under `/xiangqi-coach/`. |
| `npm run check:app` | Headless Chrome at 375x812: plays a full Learn game against level 1, a short Rated game with one bad move, opens the review, checks the puzzle task and move progress, solves a puzzle after one deliberate wrong move, completes a lesson step, opens Progress and checks the rating chart and the habit chart, leaves a running Rated game and checks it is saved as a resignation, reloads on Play during a Rated game and checks the next start records it as a resignation with the notice over the Play page, checks the credits in Settings and the shipped puzzle sources, reloads offline (engine and puzzle list), and fails on any FEN, UCI or square name in visible text or when the bottom bar does not fit. Starts `app/serve.py` itself when nothing answers on port 8772. `APP_SCREENSHOTS_DIR=dir` saves screenshots. |
| `scripts/deploy-gh-pages.sh` | Builds `dist/` and publishes it on the `gh-pages` branch (see Deploy). Needs `PIKAFISH_WASM_DIR`. |
| `node app/tools/render-icons.mjs` | Renders `app/icons/icon.svg` to the PNG icons after a change to the SVG. |

`dist/` works under any base path because every URL is relative and routes are hash routes (`#/review/<id>`).

## Structure

| Path | Role |
| --- | --- |
| `app/main.ts` | Entry: the shell (header, page area, bottom nav), the `PAGES` list, router start, early engine load. |
| `app/router.ts` | Hash router, the `Page` interface and the leave guard. |
| `app/pages/*-page.ts` | One module per page: home, play, puzzles, lessons, progress, review, history, settings. |
| `app/board/board-view.ts` | The shared SVG board. |
| `app/board/game-helpers.ts` | Check square and Vietnamese move list of a `Game`. |
| `app/engine/engine-service.ts` | The one ffish rules oracle and one Pikafish WASM engine, with load status for the loading screen. |
| `app/engine/cached-uci-engine.ts` | `UciEngine` with an LRU of search results (see Engine below). |
| `app/play/play-session.ts` | The game against the bot: turn loop, Learn-mode coaching, end, rating, saving. |
| `app/play/learn-coach.ts` | Learn-mode rules (when the coach stops, what it asks, which squares it highlights) and `LEARN_SEARCH`. |
| `app/play/rated-game-recovery.ts` | Records a Rated game a closed or reloaded page left in progress (see Rated games). |
| `app/puzzles/` | Puzzle rules (`puzzle-run.ts`: move check, scoring, statuses, next suggestion, wrong-move feedback), hints, labels and the task shown above the board, goal and move count (`puzzle-hints.ts`), the solver view. |
| `app/lessons/` | Lesson rules (`lesson-steps.ts`: item order, move matching, statuses) and the lesson player view. |
| `app/progress/` | Habit counts of finished games and the game review that produces them (`game-habits.ts`), weekly grouping, the SVG rating chart and the SVG habit chart. |
| `app/content/content-data.ts` | Fetches and validates `data/puzzles.json` and `data/lessons.json`. |
| `app/engine/start-timeout.ts` | The 45 s engine start deadline. |
| `app/storage/database.ts` | IndexedDB: rating, rating history, games, puzzle attempts, lesson progress, settings, export and import. |
| `app/storage/storage-schema.ts` | Stored types and the backup file validation. |
| `app/ui/` | DOM helper, Vietnamese labels, the engine loading screen, and `error-text.ts` (see Errors). |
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

`render` runs on every visit and gets a fresh container element: the router replaces the previous visit's container with it, so DOM writes from a page that is still awaiting storage or a fetch when the user leaves land in a detached node and never in the next page. `signal` aborts when the user leaves. Check it after an `await` and before anything with a side effect: saving to IndexedDB, starting a timer or an engine search, or consuming one-time state. A save the user already triggered (a puzzle try, a confirmed resignation) still completes. A page can veto leaving with `setLeaveGuard(guard)` from `router.ts`: the guard runs before the next route renders, returns false to stay, or a promise to make the next page wait (Play uses it for Rated games, see below). When the guard says no, the router moves the browser back to the entry of the page on screen (`history.go` after Back or Forward, `history.back` after a link tap), so no history entry is rewritten. Every entry the router shows carries its index in `history.state` for this. An entry without an index is either new (a tap on a hash link, which the router notices) or one an older version of the app left; Back onto the latter returns with `history.go(1)`. Known limit: such old entries cannot be told apart from Forward, so in the first session after an update, a cancelled Forward onto an old entry, or a later cancelled Back from one, can land one entry off or ask twice. Wrap DOM building in `h(tag, props, ...children)` from `app/ui/dom.ts`, which never parses HTML.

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

A Rated game counts once the player has made a move. Tapping "Ván mới" or leaving the Play page during such a game asks for confirmation that it counts as a loss; on confirm the game ends as the player's resignation, the rating is updated and the game is saved before the next page opens.

A reload or a closed tab does not escape the loss. After every move, once the player has moved, the session writes the game so far to `meta`, under `ratedGameInProgress:<game id>` (one marker per game, so two tabs never overwrite each other), and holds a Web Lock named after the game. At start-up, before the first page reads the rating, `rated-game-recovery.ts` asks for the lock of every marker; a lock is granted once no live page plays that game. The game is then recorded as the player's resignation (or with its real result when the last move already ended it): game, rating, history entry and the removed marker in one transaction. A banner over the first page that opens says so, whatever the page. A second tab does not record a game the first tab is still playing, because its lock request waits until that tab ends the game and removes the marker. Start-up waits at most 1.5 s for the locks.

Saving a finished game is idempotent (`app/storage/rating-writes.ts`): the rating is read inside the save's transaction, and a game id already stored with a rating change is not rated or written again, whether the game's own page, the start-up recovery or another tab saves it. Puzzle tries read the rating inside their transaction the same way. Saving a finished game removes its marker in the same transaction.

The bot judges its candidates by the game's end rules (`src/bot/choose-bot-move.ts`): it never plays the third perpetual check, which the app scores as a loss, and it avoids a repetition or 60-move draw when another candidate in its choice window scores above a draw.

## Puzzles

`#/puzzles` lists the 253 puzzles of `data/puzzles/puzzles.json`, filtered by theme and difficulty, and suggests the untried puzzle whose rating is closest to the player's. `#/puzzles/<id>` is the solver: the player plays the solution's moves, the app plays the replies. A different move that mates on the spot also solves it.

- Wrong move: the move stays on the board with "Chưa phải đáp án." and, when the board shows it for sure, why: the moved piece can be taken, or a mating puzzle got a move without check. When the engine is already loaded, a depth 10 search adds the refuting reply in Vietnamese notation and draws it as an arrow. "Đi lại" takes the move back.
- Hints: the puzzle file has no hint text, so three hints come from its data, one at a time: a question about the idea (the mating pattern or the tactical theme, with the enemy general highlighted for mates), then the piece that strikes, then the move itself phrased as a question.
- Scoring: only the first try of a puzzle changes the rating, through `updateFromPuzzle` against the puzzle's rating. A solve with no wrong move and no hint is a win; a wrong move or a hint makes the try a loss, as on lichess. The try is saved the moment its outcome is known (first wrong move or hint, or a clean solve), so leaving afterwards does not undo a failure, and saved again when the line is finished. The rating history entry has `source: 'puzzle'`.
- Attribution: online puzzles show the collection name, link and license from their `source`.

## Lessons

`#/lessons` lists the 20 lessons of `data/lessons/lessons.json` by module with their status (new, in progress, done) and a button to continue. `#/lessons/<id>` plays the steps in order, then the quiz. A move step accepts any move in `accept`; when the step has a scripted `reply`, the board continues with the first accepted move and that reply, because the step text describes that line, and says so when the player found another accepted move. Wrong moves show the step's `wrong` text and the board waits for another try; the step's hint is one tap away, and after two wrong tries "Xem đáp án" draws the answer. The quiz counts items answered right on the first try without help. Progress is saved on every screen change and the lesson resumes there.

## Progress

`#/progress` shows the rating as "1234 ± 80" (the Glicko RD), the suggested bot level, an inline SVG chart of every rating update (circles for Rated games, squares for puzzles, evenly spaced in update order, last 300), the habits per ISO week (a stacked bar chart, one colour per mistake reason, and one text line per week; the last 8 weeks), puzzle and lesson totals, and the link to the game history.

Habits come from every finished game: how many of the player's moves showed each mistake reason, stored with the game as `habits`. A Learn game counts them at the end from the reviews made during play, but only when every move of the player was reviewed; otherwise the counts stay missing. Learn mode reviews the move that ends the game too: a third repetition or perpetual check that throws a game away stops like any mistake, and only "Giữ nước" ends the game. A Rated game runs the game review in the background after its result is saved; starting a new game stops it between moves, so the new game's first bot move may wait for the searches of one move review (well under a second on desktop) but never for the rest of the game.

A game still without counts is reviewed when its Review opens, or from Progress. When the engine is loaded, Progress counts such games at once, one at a time; when it is not, Progress shows how many games lack counts and a button "Tính thói quen cho N ván", so opening Progress never starts the engine download by itself. Leaving the page stops the counting between moves. A failed count shows "Chưa đếm được lỗi của N ván" with "Thử lại".

## Storage

IndexedDB database `xiangqi-coach`, version 2: `meta` (`rating`, `settings`), `ratingHistory` (entries with `source: 'game' | 'puzzle'`), `games` (`StoredGame`, with the computed review kept in `review` and the habit counts in `habits`), `puzzleAttempts` (`PuzzleAttempt`, one per try) and `lessonProgress` (`LessonProgress`, one per lesson). Version 2 added the last two stores. Settings exports everything as one JSON file (backup version 2). Import validates the file with `validateBackup`, which replays every game's moves, drops stored reviews and keeps valid habit counts, then replaces all data; a version 1 file imports with no puzzle attempts and no lesson progress. `meta` entries `ratedGameInProgress:<game id>` hold the Rated games in progress (see Rated games); they are not exported.

When another tab still has an older database version open, the upgrade waits. The app shows a banner asking to close the other tabs of the app and keeps waiting on the same open request, which succeeds once they close; storage calls wait instead of failing. Every connection closes itself on `versionchange`, so a later upgrade is not blocked by this version.

## Offline and isolation

`app/sw.js` adds COOP/COEP to every same-origin response, which GitHub Pages cannot send, and caches cache-first: the shell at install, including `data/puzzles.json`, `data/lessons.json` and the license files, and the engine files on first fetch. Both fetch past the browser's HTTP cache (`cache: 'reload'`), so a new version never stores a file the HTTP cache kept from the previous deploy (GitHub Pages sends `max-age=600`). Puzzles and lessons need no engine, so they work offline once the first visit has installed the worker. `index.html` reloads the page once when it is not yet cross-origin isolated. The build writes version hashes of the shell and engine files into `sw.js`, so a deploy with changed files installs a new worker that drops the old caches.

## Errors

Raw error messages are English, may name a position, and are written for developers. The UI never shows them: `errorText(error, fallback)` from `app/ui/error-text.ts` logs the raw error with `console.error` and returns the fixed Vietnamese `fallback`, or the message of a `PlayerError`, whose text is a Vietnamese sentence written for the player (data load failures, an invalid backup file, the engine start timeout). `UciEngine` errors keep the FEN in their `fen` field, never in the message.

## Credits

Settings has a "Nguồn và giấy phép" section: the app's GPLv3 license (`LICENSE.txt`), Pikafish (GPLv3, `engine/COPYING.txt`), the NNUE license note and its ODbL training data, Fairy-Stockfish, the WASM build's origin, and the puzzle collections with their licenses. The build copies `data/puzzles/SOURCES.md` to `dist/data/puzzle-sources.txt` (served as text so a browser shows it), which carries the XiangqiBench MIT notice and the CC0 note of chess-train; Settings links to it.

## Deploy

GitHub Pages serves the `gh-pages` branch at https://chinhnt113.github.io/xiangqi-coach/. There are no GitHub Actions (the CLI token has no `workflow` scope), so deploys run from a machine:

```bash
PIKAFISH_WASM_DIR=engine-bin/wasm scripts/deploy-gh-pages.sh
```

The script runs `npm run build:app`, copies `dist/` to a temporary directory with a `.nojekyll` file, and builds a commit from it with a temporary index, outside the working tree. The commit's parent is the current tip of `origin/gh-pages`, fetched into a private ref, so the push is a plain fast-forward; the script never force-pushes. When the build is identical to what `gh-pages` serves, it pushes nothing. When origin has no `gh-pages` branch, the first commit creates it. Run it from a clean checkout of the commit to publish: the deploy commit's message names it, and a dirty tree is flagged in the message and on the console.

After a deploy, open the site once online so the new service worker installs; it drops the old caches.
