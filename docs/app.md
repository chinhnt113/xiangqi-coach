# App

The browser app in `app/` is a PWA written in TypeScript without a UI framework. esbuild bundles it into `dist/app.js`; the coach, game, bot and rating logic come from `src/`. All UI text is Vietnamese, and normal play never shows a FEN, a UCI move or a square name: moves appear in Vietnamese notation and pieces are highlighted on the board.

## Commands

| Command | What it does |
| --- | --- |
| `npm run build:app` | Builds `dist/` for static hosting. Copies the engine from `PIKAFISH_WASM_DIR` (default `demo/engine`, see the README's Engine section). |
| `npm run serve:app` | Serves `dist/` with COOP/COEP on port 8772, at `/` and under `/xiangqi-coach/`. |
| `npm run check:app` | Headless Chrome at 375x812: plays a full Learn game against level 1, a short Rated game, opens the review, reloads offline, and fails on any FEN, UCI or square name in visible text. Starts `app/serve.py` itself when nothing answers on port 8772. `APP_SCREENSHOTS_DIR=dir` saves screenshots. |
| `node app/tools/render-icons.mjs` | Renders `app/icons/icon.svg` to the PNG icons after a change to the SVG. |

`dist/` works under any base path because every URL is relative and routes are hash routes (`#/review/<id>`).

## Structure

| Path | Role |
| --- | --- |
| `app/main.ts` | Entry: the shell (header, page area, bottom nav), the `PAGES` list, router start, early engine load. |
| `app/router.ts` | Hash router and the `Page` interface. |
| `app/pages/*-page.ts` | One module per page: home, play, review, history, settings. |
| `app/board/board-view.ts` | The shared SVG board. |
| `app/board/game-helpers.ts` | Check square and Vietnamese move list of a `Game`. |
| `app/engine/engine-service.ts` | The one ffish rules oracle and one Pikafish WASM engine, with load status for the loading screen. |
| `app/engine/cached-uci-engine.ts` | `UciEngine` with an LRU of search results (see Engine below). |
| `app/play/play-session.ts` | The game against the bot: turn loop, Learn-mode coaching, end, rating, saving. |
| `app/play/learn-coach.ts` | Learn-mode rules (when the coach stops, what it asks, which squares it highlights) and `LEARN_SEARCH`. |
| `app/storage/database.ts` | IndexedDB: rating, rating history, games, settings, export and import. |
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

2. Add it to `PAGES` in `app/main.ts`. Nav order today: home 0, play 10, history 90; settings sits behind the gear in the header. The bar scrolls sideways past five items.
3. Link to it with `routeHash('puzzles', id)`.

`render` runs on every visit. `signal` aborts when the user leaves; stop async work then. Wrap DOM building in `h(tag, props, ...children)` from `app/ui/dom.ts`, which never parses HTML.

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

The first visit downloads the net (about 50 MB, in 20 MB parts). The loading screen shows the progress.

## Storage

IndexedDB database `xiangqi-coach`, version 1: `meta` (`rating`, `settings`), `ratingHistory` (entries with `source: 'game' | 'puzzle'`, so puzzles can add theirs), `games` (`StoredGame`, with the computed review kept in `review`). Settings exports everything as one JSON file. Import validates the file with `validateBackup`, which replays every game's moves and drops stored reviews, then replaces all data.

## Offline and isolation

`app/sw.js` adds COOP/COEP to every same-origin response, which GitHub Pages cannot send, and caches cache-first: the shell at install, the engine files on first fetch. `index.html` reloads the page once when it is not yet cross-origin isolated. The build writes version hashes of the shell and engine files into `sw.js`, so a deploy with changed files installs a new worker that drops the old caches.
