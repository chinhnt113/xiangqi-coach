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

## License and credits

This project is licensed under the GNU General Public License version 3 or later (see `LICENSE`).

- [Pikafish](https://github.com/official-pikafish/Pikafish), the xiangqi engine, GPLv3.
- Pikafish NNUE weights from [official-pikafish/Networks](https://github.com/official-pikafish/Networks), under their own NNUE license: legal use only, and no commercial use without permission from the Pikafish team. A commercial fork must get that permission or switch to a different net, for example the CC0 xiangqi nets of Fairy-Stockfish.
- The nets are trained on data from the Pika Xiangqi Zero project, released under the Open Database License (ODbL).
- [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) through the `ffish` package, used as the rules oracle, GPLv3.
- The browser entry points of the Pikafish WASM build are adapted from [brianhliou/pikafish-wasm](https://github.com/brianhliou/pikafish-wasm), GPLv3.
