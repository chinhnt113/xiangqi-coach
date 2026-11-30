// Cross-check: our legal move generator must agree exactly with ffish on positions from seeded random
// playouts. Positions are rebuilt from FEN, so ffish has no game history and no repetition rule can
// remove a move; any difference is a real disagreement and fails the test.

import { beforeAll, describe, expect, it } from 'vitest';
import { moveToUci, parseUciMove } from '../src/board/board-types.js';
import { parseFen, toFen } from '../src/board/parse-fen.js';
import { attacksFrom } from '../src/board/attack-generator.js';
import { legalMoves } from '../src/board/legal-moves.js';
import { createRulesOracle, mulberry32, type RulesOracle } from '../src/board/rules-oracle.js';
import { loadFfishNode } from '../src/board/load-ffish-node.js';

const SEED = 20261130;
const PLAYOUTS = 2300;
const MAX_PLIES = 150;
const MIN_DISTINCT_POSITIONS = 2000;

interface Mismatch {
  playout: Playout;
  fen: string;
  onlyOurs: string[];
  onlyOracle: string[];
  missingCaptureAttacks: string[];
}

/** Arguments that replay a playout: oracle.randomPlayout(seed, plies). */
interface Playout {
  seed: number;
  plies: number;
}

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('legal moves cross-check against ffish', () => {
  it(`matches ffish on at least ${MIN_DISTINCT_POSITIONS} random playout positions`, () => {
    const started = performance.now();
    const lengths = mulberry32(SEED);
    // Final position of each playout, keyed by FEN, remembering the playout seed for replay.
    const positions = new Map<string, Playout>();
    for (let i = 0; i < PLAYOUTS; i++) {
      const plies = Math.floor(lengths() * (MAX_PLIES + 1));
      const fens = oracle.randomPlayout(SEED + i, plies);
      const last = fens[fens.length - 1];
      if (last !== undefined && !positions.has(last)) positions.set(last, { seed: SEED + i, plies });
    }

    const mismatches: Mismatch[] = [];
    for (const [fen, playout] of positions) {
      const board = parseFen(fen);
      expect(toFen(board), `FEN round trip, playout ${JSON.stringify(playout)}`).toBe(fen);

      const ours = new Set(legalMoves(board).map(moveToUci));
      const theirs = new Set(oracle.legalMoves(fen));
      // Every oracle capture must also appear in our attack set for the moving piece.
      const missingCaptureAttacks = [...theirs].filter((uci) => {
        const { from, to } = parseUciMove(uci);
        return board.cells[to] != null && !attacksFrom(board, from).includes(to);
      });
      const onlyOurs = [...ours].filter((m) => !theirs.has(m));
      const onlyOracle = [...theirs].filter((m) => !ours.has(m));
      if (onlyOurs.length || onlyOracle.length || missingCaptureAttacks.length) {
        mismatches.push({ playout, fen, onlyOurs, onlyOracle, missingCaptureAttacks });
      }
    }

    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`cross-check: base seed ${SEED}, ${positions.size} distinct positions, ${mismatches.length} mismatches, ${seconds} s`);
    if (mismatches.length > 0) {
      console.error(`cross-check mismatches (replay with oracle.randomPlayout(seed, plies) or the FEN):\n${JSON.stringify(mismatches.slice(0, 20), null, 2)}`);
    }
    expect(positions.size).toBeGreaterThanOrEqual(MIN_DISTINCT_POSITIONS);
    expect(mismatches).toEqual([]);
  }, 60_000);
});
