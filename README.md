# xiangqi-coach

Analysis core for a free, open-source xiangqi (Chinese chess) teaching app. Given a position, it builds a fact sheet: engine evaluation plus concepts a learner can act on (hanging pieces, cannon screen threats, pins, open files, palace safety). Every threat in the fact sheet carries an engine verdict, so later explanations never claim a threat the engine refutes.

Status: prototype.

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

## Labeling positions

Detector quality is measured against positions the project owner labels by hand, blind: label from the board alone, before looking at any detector output, so the numbers are not anchored on the code.

1. List positions in a JSON file, each `{ "id", "source", "fen" }` or `{ "id", "source", "moves": [...], "ply": n }` (UCI moves with ranks 0-9 from the start position; `ply` is how many to play). See `data/positions-to-label.example.json`.
2. Run `npm run label:sheet -- --in positions.json --out-html sheet.html --out-template labels.json`.
3. Print `sheet.html` (one position per page) and fill the form by hand, then copy the answers into `labels.json`. Piece references look like `N@g7` (uppercase Red, lowercase Black); the format is in `src/evaluation/label-types.ts`, and `validateLabeledPositions` checks a filled file.

## License and credits

This project is licensed under the GNU General Public License version 3 or later (see `LICENSE`).

- [Pikafish](https://github.com/official-pikafish/Pikafish), the xiangqi engine, GPLv3.
- Pikafish NNUE weights from [official-pikafish/Networks](https://github.com/official-pikafish/Networks), under their own NNUE license: legal use only, and no commercial use without permission from the Pikafish team. A commercial fork must get that permission or switch to a different net, for example the CC0 xiangqi nets of Fairy-Stockfish.
- The nets are trained on data from the Pika Xiangqi Zero project, released under the Open Database License (ODbL).
- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) through the `ffish` package, used as the rules oracle, GPLv3.
- The browser entry points of the Pikafish WASM build are adapted from [brianhliou/pikafish-wasm](https://github.com/brianhliou/pikafish-wasm), GPLv3.
