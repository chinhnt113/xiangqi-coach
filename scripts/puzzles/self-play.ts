// Seeded self-play that produces puzzle candidates: a full-strength engine plays a weakened one, and every
// position where the side to move has exactly one winning move becomes a candidate.
//
// The weak side picks uniformly among the engine's top WEAK_MULTIPV moves at a shallow depth, so it
// blunders the way club players do. Both sides open with random picks among the top three moves for the
// first OPENING_PLIES plies, so games diverge early. All searches are depth-limited on a hash cleared
// before each search, so a seed always yields the same game.

import { mulberry32, type RulesOracle } from '../../src/board/rules-oracle.js';
import { parseFen } from '../../src/board/parse-fen.js';
import type { AnalyseOptions, EngineResult } from '../../src/engine/uci-engine.js';
import { MIN_GAP_CP, lineValue, materialBalance, uniqueBestError } from './puzzle-line.js';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
const OPENING_PLIES = 8;
const MAX_PLIES = 160;
const STRONG_DEPTH = 10;
const WEAK_DEPTH = 4;
const WEAK_MULTIPV = 5;
const SCREEN_DEPTH = 10;
/** A game whose material gap passes this is decided; later positions are mop-up, not puzzles. */
const DECIDED_MATERIAL = 12;

export type GameCandidate = { fen: string; ply: number };

/** Plays one seeded game and returns the positions that pass the cheap one-winning-move screen. */
export async function playGame(
  seed: number,
  oracle: RulesOracle,
  analyse: (fen: string, options: AnalyseOptions) => Promise<EngineResult>,
): Promise<GameCandidate[]> {
  const random = mulberry32(seed);
  const weakSide = seed % 2 === 0 ? 'black' : 'red';
  const candidates: GameCandidate[] = [];
  let fen = START_FEN;

  for (let ply = 0; ply < MAX_PLIES; ply++) {
    if (oracle.legalMoves(fen).length === 0) break;
    const side = parseFen(fen).sideToMove;
    if (Math.abs(materialBalance(fen, 'red')) > DECIDED_MATERIAL) break;
    // Long shuffles approach the 60-move rule, whose counter Pikafish caps; the game has no tactics left.
    if (parseFen(fen).halfmoveClock >= 100) break;

    if (ply >= OPENING_PLIES) {
      const screen = await analyse(fen, { depth: SCREEN_DEPTH, multipv: 2 });
      const best = screen.lines[0];
      if (best && lineValue(best) >= MIN_GAP_CP && uniqueBestError(screen, best.move) === null) candidates.push({ fen, ply });
    }

    let move: string | undefined;
    if (ply < OPENING_PLIES) {
      const result = await analyse(fen, { depth: WEAK_DEPTH, multipv: 3 });
      move = result.lines[Math.floor(random() * result.lines.length)]?.move;
    } else if (side === weakSide) {
      const result = await analyse(fen, { depth: WEAK_DEPTH, multipv: WEAK_MULTIPV });
      move = result.lines[Math.floor(random() * result.lines.length)]?.move;
    } else {
      move = (await analyse(fen, { depth: STRONG_DEPTH, multipv: 1 })).lines[0]?.move;
    }
    if (!move) throw new Error(`engine returned no move in ${fen}`);
    fen = oracle.playMoves(fen, [move]);
  }
  return candidates;
}
