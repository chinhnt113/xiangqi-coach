# Architecture

The engine decides what is true, deterministic code turns the board and the engine's lines into named facts, and templates phrase only those facts in Vietnamese. No text claims something the fact sheet does not contain.

The browser app built on these modules is described in [app.md](app.md).

```mermaid
flowchart LR
  FEN[Position] --> O[Rules oracle: ffish]
  FEN --> E[UciEngine: Pikafish native or WASM]
  O --> D[Detectors]
  D --> V[Engine verdicts]
  E --> V
  V --> FS[Fact sheet]
  FS --> CS[Coach sheet: effects and goals per engine line]
  CS --> N[Position notes]
  CS --> R[Move and game review]
  N --> UI[App]
  R --> UI
```

## Modules

| Folder | Role |
| --- | --- |
| `src/board/` | Board types, FEN parsing, attack and move generation, and `RulesOracle`, a wrapper over ffish for legality, move playing and seeded random games. Moves use Pikafish UCI notation: files a to i, ranks 0 to 9 from Red's side. |
| `src/engine/` | `UciEngine`, a UCI client that runs over any `UciTransport`: a native Pikafish process in Node (`native-transport.ts`) or the WASM build in a browser worker (`wasm-transport.ts`). |
| `src/detectors/` | Five static detectors: hanging pieces, cannon screen threats, pins, open files, palace safety. |
| `src/fact-sheet/` | `buildFactSheet`: one engine search, the detectors, then engine verdicts (`confirmed`, `refuted`, `unchecked`) on hanging pieces and direct cannon threats. |
| `src/evaluation/`, `scripts/` | Labeling sheets and detector scoring against hand-labeled positions. |
| `src/cli/` | `npm run analyze` prints the fact sheet of a FEN. |
| `src/coach/` | The Vietnamese coaching layer: notation, move effects, PV goals, position notes, move and game review. |
| `src/game/` | The immutable game record (`createGame`, `playMove`, `undo`, `resign`) and the end rules in `game-status.ts`: no legal moves, threefold repetition with simplified perpetual check, the 60-move rule. Synchronous, on the project's own move generator. |
| `src/bot/` | Bot levels and `chooseBotMove`/`playBotMove`: MultiPV lines weakened by a softmax over scores and a blunder chance, judged by the game's end rules. |
| `src/rating/` | Glicko-2 for Rated games and puzzles, and the bot level suggested by a rating. |
| `app/` | The PWA: pages, board view, play session, puzzles, lessons, progress, IndexedDB storage, service worker. See [app.md](app.md). |

## Engine

`UciEngine.analyse(fen, { depth?, movetime?, multipv })` runs one MultiPV search and returns the deepest exact line per rank, scores from the side to move. Calls queue, so one engine serves one search at a time. Every search sends `ucinewgame` first, so a position gives the same result whatever ran before, and a position Pikafish refuses fails the search with the engine's `CRITICAL ERROR` line on both builds. Native Pikafish is used for tests and build-time analysis; the app uses the WASM build in a worker, which needs a cross-origin isolated page. GitHub Pages cannot send the COOP and COEP headers, so the app's service worker `app/sw.js` adds them; the demo uses `demo/coi-sw.js` for the same job.

## Fact sheet

A `FactSheet` holds the canonical FEN, side to move, the engine's evaluation and MultiPV lines, material per side, and the facts with ids `f1..fn`. Engine verdicts apply to hanging pieces and direct cannon threats that do not target the general. A capture by the side to move is `confirmed` when it scores within 50 cp of the best move; a capture by the other side is judged the same way after a null move ("if I passed, would they take it?"). Latent threats, checks, and positions where the null move is impossible stay `unchecked` with a reason.

## Coach layer

The coach reads a coach sheet: the fact sheet plus, for each engine line, the move's effects and the line's goals.

- `vietnamese-notation.ts`: moves as Vietnamese books write them ("Pháo 2 bình 5", trước/giữa/sau for same pieces on one file), lines tagged with side and captures, and piece names for notes ("pháo đỏ", or "pháo đỏ cột 2" when two of the same appear in one note).
- `move-effects.ts`: what a move does at once. Captures, check, rescued pieces, new targets, pieces left hanging, development, and own pieces it frees (2 or more new squares).
- `pv-goals.ts`: plays the line (6 plies, grown past exchanges up to 10) and diffs the facts at its end with now: material, checks, new pins and discovered checks, the opponent's palace, chariots, soldiers across the river, square control.
- `capture-claims.ts`: the engine-checked captures of a fact sheet, one per target, marked `ours` (the side to move can take) or `theirs` (the opponent could take after a pass). Every material claim in the coach quotes these.
- `explain-position.ts` with `explain-capture-notes.ts`, `explain-background-notes.ts` and `explain-goals.ts`: the notes for the side to move.
- `move-review.ts`, `game-review.ts`, `explain-review.ts`: grades, reasons, habits and their Vietnamese text.

Every note is a `CoachNote`:

```ts
interface CoachNote {
  topic: string; // stable machine name: "threat", "best_move", "ignored_threat", "habit", ...
  text: string; // Vietnamese; never contains square names, FEN or UCI
  squares: string[]; // UCI squares the board should highlight with this note
}
```

### API for the app

Import from `src/coach/index.ts`. `oracle` is a `RulesOracle` (Node: `createRulesOracle(await loadFfishNode())`; browser: `createRulesOracle(ffishEs6Module)`), `engine` a `UciEngine`.

| Function | Use |
| --- | --- |
| `buildCoachSheet(fen, { oracle, engine, depth?, movetime?, multipv?, thresholdCp?, detectors? }): Promise<CoachSheet>` | Analyse a position. `engine` may be `null` for static facts only. Defaults: depth 14 when no movetime, MultiPV 5, all detectors. Throws on an illegal FEN. |
| `explainPosition(coach, oracle): CoachNote[]` | Notes for the side to move, in reading order: in check, evaluation, threats, opportunities, best move, plan, alternatives, traps, lesser captures, false alarms, pins, discovered checks, checks, palace, development. |
| `reviewMove(fen, move, { oracle, engine, game?, depth?, movetime?, multipv? }): Promise<MoveReview>` | Grade one move (`best`, `good`, `inaccuracy`, `mistake`, `blunder`) with reasons. Default depth 12, MultiPV 5. `game` is the game record at `fen`, so repetition and perpetual check count the moves before it; without it the position is judged as a new game. Throws on an illegal move. Use in Learn mode after the player moves. |
| `explainMoveReview(review): CoachNote[]` | Topics `grade`, then one per reason (`ends_game`, `allows_mate`, `missed_mate`, `fell_into_trap`, `ignored_threat`, `missed_capture`, `loses_material`, `positional`), then `question`. A missed chance (see `isMissedChance`) is labelled "Bỏ lỡ cơ hội" and its grade note adds the engine's line after the played move. |
| `isMissedChance(review)`, `gradeLabel(review)` | A mistake or blunder with `review.missedChance`: its only reasons are `missed_capture` or `missed_mate` and it scores within 50 cp of the best move that is not the missed capture or mate. The grade stays for counting; the label, the Learn stop, the review badge and the game summary tell it as a missed chance. Reviews stored before the field existed keep the old label. |
| `reviewGame(moves, { oracle, engine, fen?, side?, depth?, ... }): Promise<GameReview>` | Review a game (UCI moves) for one side or both: per-move reviews with `ply`, grade counts, habits by frequency. Each move is reviewed with the game record, so end rules see the history. Throws on an illegal move, naming the ply. |
| `explainGameReview(game): CoachNote[]` | Topics `summary` and `habit` (top 3, each with the question to practise). Per-move text comes from `explainMoveReview`. |
| `moveToVietnamese(board, uci)`, `lineToVietnamese(board, moves)` | Notation for move lists and history panels. `board` is `parseFen(fen)`. |
| `HABITS`, `GRADE_VI` | Vietnamese names and questions per reason, and grade labels. |
| `captureClaims(sheet)`, `moveEffects(board, uci, oracle)`, `pvGoals(board, pv, oracle)`, `explainGoals(goals)` | Lower-level pieces, for hint questions and custom views. |

A move that ends the game under the app's rules (`src/game/game-status.ts`) is scored by the result instead of a search of the position after it: a draw as 0 cp with WDL `[0, 1000, 0]`, a win as mate in 1, a loss as the worst score. Engine lines whose move ends the game are rescored the same way before grading. A draw or loss the player could have avoided gets the reason `ends_game`. The engine sees only a FEN, so it knows neither a repetition nor the app's perpetual-check rule, and Pikafish refuses a 60-move counter above 119.

A review costs one fact sheet per move, plus one shallower search when the played move is not among the engine's lines. Native, depth 12, one thread: about 0.15 s per move.
