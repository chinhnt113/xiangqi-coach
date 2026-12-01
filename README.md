# xiangqi-coach

Analysis core for a free, open-source xiangqi (Chinese chess) teaching app. Given a position, it builds a fact sheet: engine evaluation plus concepts a learner can act on (hanging pieces, cannon screen threats, pins, open files, palace safety). Every threat in the fact sheet carries an engine verdict, so later explanations never claim a threat the engine refutes.

Status: prototype. Project context lives in `docs/`: [project overview](docs/project-overview.md), [architecture](docs/architecture.md), [the app](docs/app.md), [decisions](docs/decisions.md) and [research summary](docs/research-summary.md).

## App

`app/` is the PWA: play against the bot with the coach, game review, puzzles, lessons, rating and progress, all in Vietnamese and offline after the first load. [docs/app.md](docs/app.md) has the structure, the commands and the storage format.

```bash
PIKAFISH_WASM_DIR=engine-bin/wasm npm run build:app   # dist/ for static hosting
npm run serve:app                                     # http://localhost:8772/xiangqi-coach/
npm run check:app                                     # in a second shell: headless Chrome check
PIKAFISH_WASM_DIR=engine-bin/wasm scripts/deploy-gh-pages.sh   # publish dist/ on the gh-pages branch
```

The deploy script pushes a fast-forward commit on top of `origin/gh-pages` and never force-pushes; see Deploy in [docs/app.md](docs/app.md).

## Requirements

- Node 24 or newer
- A native Pikafish binary and its net for build-time analysis and tests (see below)

## Setup

```bash
npm install
npm test
```

## Engine

`src/engine/uci-engine.ts` drives Pikafish over UCI. `UciEngine.analyse(fen, { depth, movetime, multipv })` returns the deepest line per MultiPV rank with a centipawn or mate score, WDL and principal variation, from the side to move's point of view; `redPov` converts a score to Red's point of view. The same client runs on native Pikafish in Node (`native-transport.ts`) and on Pikafish WASM in the browser (`wasm-transport.ts`).

Native Pikafish reads two environment variables:

- `PIKAFISH_BIN`: path to the native Pikafish binary. The engine tests are skipped when it is unset.
- `PIKAFISH_NNUE`: path to `pikafish.nnue`, passed to the engine as `EvalFile`.

`scripts/build-pikafish-native.sh [target-dir]` clones official Pikafish at the pinned commit into `engine-bin/` (gitignored), builds it for the host, downloads the `master-net` net unless `PIKAFISH_NNUE` already points at one, and prints both values:

```bash
eval "$(scripts/build-pikafish-native.sh | sed 's/^/export /')"
npm test
```

The browser build is Pikafish plus `engine-build/pikafish-wasm.patch`, compiled with Emscripten. `PIKAFISH_NNUE=... scripts/build-pikafish-wasm.sh [out-dir]` reproduces it in Docker (`emscripten/emsdk:3.1.74`) and splits the net into 20 MB parts. The browser demo analyses one position with MultiPV 3 and prints the result:

```bash
PIKAFISH_WASM_DIR=engine-bin/wasm npm run demo   # copies the engine into demo/engine, bundles, serves http://localhost:8771/
npm run check:demo                               # in a second shell: headless Chrome check
```

`demo/serve.py` sends the COOP and COEP headers the threaded WASM build needs. On hosts that cannot set headers, `demo/coi-sw.js` adds them through a service worker.

## Coach

`src/coach/` turns a fact sheet into Vietnamese coaching for the side to move, and reviews a player's moves. Moves are written in Vietnamese notation ("Pháo 2 bình 5"), pieces by kind and colour ("pháo đỏ"), and every note is `{ topic, text, squares }`: the text never shows square names, FEN or UCI, and `squares` are the board squares to highlight. Material claims come only from engine verdicts.

```ts
import { buildCoachSheet, explainPosition, reviewMove, explainMoveReview, reviewGame, explainGameReview } from './src/coach/index.js';

const coach = await buildCoachSheet(fen, { oracle, engine });           // fact sheet plus effects and goals per engine line
const notes = explainPosition(coach, oracle);                            // threats, best move, plan, traps, pins, palace...
const review = await reviewMove(fen, 'e9e8', { oracle, engine });        // grade, reasons, the question to ask next time
const game = await reviewGame(moves, { oracle, engine, side: 'black' }); // per-move reviews and recurring habits
```

The full API, the grading rules and their thresholds are in [docs/architecture.md](docs/architecture.md) and [docs/decisions.md](docs/decisions.md).

## Labeling positions

Detector quality is measured against positions the project owner labels by hand, blind: label from the board alone, before looking at any detector output, so the numbers are not anchored on the code.

1. List positions in a JSON file, each `{ "id", "source", "fen" }` or `{ "id", "source", "moves": [...], "ply": n }` (UCI moves with ranks 0-9 from the start position; `ply` is how many to play). See `data/positions-to-label.example.json`.
2. Run `npm run label:sheet -- --in positions.json --out-html sheet.html --out-template labels.json`.
3. Print `sheet.html` (one position per page) and fill the form by hand, then copy the answers into `labels.json`. Piece references look like `N@g7` (uppercase Red, lowercase Black); the format is in `src/evaluation/label-types.ts`, and `validateLabeledPositions` checks a filled file.

Label hanging pieces and cannon threats only when they are real: a piece whose capture loses material, or a cannon capture that loses, is left out. The evaluation ignores threats the engine marks `refuted`, so a refuted threat in the labels shows up as a false negative.

### Evaluating detectors

```bash
npm run evaluate -- --labels data/labeled-positions.json --depth 14 --thresholds 30,50,100 --json results.json
```

All flags are optional and default to the values shown, except `--json`, which writes the full per-threshold results only when given. The script needs `PIKAFISH_BIN` and `PIKAFISH_NNUE` (see Engine). It validates the label file first, then builds a fact sheet for every position once per verdict threshold and compares it with the labels:

- Hanging pieces, cannon threats and pins are matched item by item (piece; attacker, target and kind; pinned piece, pinner and kind) and scored by precision and recall. Facts the engine marks `refuted` do not count as claims; `unchecked` ones do.
- Open files are scored by agreement over the 9 files (open, semi-open for Red, semi-open for Black, or closed), palace weak points by agreement over the 18 palace points.

Targets: precision of at least 90% and recall of at least 80% for hanging pieces, cannon threats and pins; at least 90% agreement for open files and palace weak points; no `confirmed` threat that the labels reject. A ratio with a zero denominator prints `n/a` and fails only when labels of that kind exist. The script prints the table at 50 cp, one sweep line per threshold, then every false positive, false negative and field disagreement with the position id and FEN. Exit code 0 means every target is met at 50 cp, 1 means at least one target is missed, 2 means bad arguments, an invalid label file or a failed run.

`data/smoke-labeled-positions.json` holds six composed, engine-checked positions that exercise every detector at least once. They prove the tooling runs end to end; they are not the blind evaluation set.

## License and credits

This project is licensed under the GNU General Public License version 3 or later (see `LICENSE`).

- [Pikafish](https://github.com/official-pikafish/Pikafish), the xiangqi engine, GPLv3.
- Pikafish NNUE weights from [official-pikafish/Networks](https://github.com/official-pikafish/Networks), under their own NNUE license: legal use only, and no commercial use without permission from the Pikafish team. A commercial fork must get that permission or switch to a different net, for example the CC0 xiangqi nets of Fairy-Stockfish.
- The nets are trained on data from the Pika Xiangqi Zero project, released under the Open Database License (ODbL).
- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) through the `ffish` package, used as the rules oracle, GPLv3.
- The browser entry points of the Pikafish WASM build are adapted from [brianhliou/pikafish-wasm](https://github.com/brianhliou/pikafish-wasm), GPLv3.
