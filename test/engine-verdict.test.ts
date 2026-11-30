// Engine verdict tests. Hand-made threat facts stand in for the detectors. The native block runs against real Pikafish and is skipped when PIKAFISH_BIN is unset.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { parseFen } from '../src/board/parse-fen.js';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { createNativeTransport } from '../src/engine/native-transport.js';
import { UciEngine } from '../src/engine/uci-engine.js';
import { attachEngineVerdicts } from '../src/fact-sheet/engine-verdict.js';
import type { DetectedFact, EngineVerdict } from '../src/fact-sheet/fact-types.js';

const PENDING: EngineVerdict = { status: 'unchecked', reason: 'pending' };
// Black palace fully guarded so the positions below have no quick mates for Red.
const FREE_CHARIOT = '2bakab2/9/9/9/r8/9/9/9/9/R2K5 w'; // Ra0xa5 wins an undefended chariot
// Middlegame where Rb2xb4 grabs a cannon defended by the chariot on b7: best line about +100, the capture about -450.
const POISONED_CANNON = '1nbak1bnr/4a4/1r7/2p3p1p/p3p4/1c2P2c1/P1P3P1P/1RC2ANC1/9/1NBAK1B1R w - - 14 8';
const HORSE_HANGS_BLACK_TO_MOVE = '2bakab2/9/9/9/n8/9/9/9/9/R2K5 b';
const BLACK_IN_CHECK = '2bakab2/9/9/9/n8/9/9/9/4R4/R2K5 b'; // Re1 checks ke9

function hanging(piece: string, side: 'red' | 'black', attackers: string[]): DetectedFact {
  return { type: 'hangingPiece', piece, side, attackers, defenders: [], valueAtStake: 4, engine: PENDING };
}

function cannon(kind: 'direct' | 'latent', targetsGeneral: boolean): DetectedFact {
  return {
    type: 'cannonThreat', kind, attacker: 'C@e2', target: targetsGeneral ? 'k@e9' : 'p@e6',
    screen: 'P@e3', screenOwner: 'own', targetsGeneral, engine: PENDING,
  };
}

const verdicts = (facts: DetectedFact[]): (EngineVerdict | undefined)[] =>
  facts.map((fact) => ('engine' in fact ? fact.engine : undefined));

let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('attachEngineVerdicts without an engine', () => {
  it('marks direct threats no-engine, latent and general targets with their own reason, and passes other facts through', async () => {
    const fen = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b';
    const openFile: DetectedFact = { type: 'openFile', file: 'e', status: 'open', chariots: [], tags: ['central'] };
    const facts = [cannon('direct', false), cannon('latent', false), cannon('direct', true), hanging('p@e6', 'black', ['C@e2']), openFile];
    const out = await attachEngineVerdicts(facts, { fen, board: parseFen(fen), oracle, engine: null, best: null });
    expect(verdicts(out)).toEqual([
      { status: 'unchecked', reason: 'no-engine' },
      { status: 'unchecked', reason: 'latent' },
      { status: 'unchecked', reason: 'targets-general' },
      { status: 'unchecked', reason: 'no-engine' },
      undefined,
    ]);
    expect(out[4]).toBe(openFile);
  });
});

describe.skipIf(!process.env.PIKAFISH_BIN)('attachEngineVerdicts with native Pikafish', () => {
  let engine: UciEngine;
  beforeAll(() => {
    engine = new UciEngine(createNativeTransport());
  });
  afterAll(() => engine.close());

  const check = async (fen: string, facts: DetectedFact[], multipv = 5) => {
    const best = await engine.analyse(fen, { depth: 10, multipv });
    const out = await attachEngineVerdicts(facts, { fen, board: parseFen(fen), oracle, engine, best });
    return { best, verdict: verdicts(out)[0] };
  };

  it('confirms capturing a free undefended chariot', async () => {
    const { verdict } = await check(FREE_CHARIOT, [hanging('r@a5', 'black', ['R@a0'])]);
    expect(verdict?.status).toBe('confirmed');
    expect(verdict?.line?.[0]).toBe('a0a5');
    expect(verdict?.lossCp).toBeLessThanOrEqual(50);
  });

  it('refutes a capture inside MultiPV that loses the chariot, citing the best line', async () => {
    const { best, verdict } = await check(POISONED_CANNON, [hanging('c@b4', 'black', ['R@b2'])], 40);
    expect(best.lines.map((line) => line.move)).toContain('b2b4');
    expect(verdict?.status).toBe('refuted');
    expect(verdict?.line).toEqual(best.lines[0]?.pv);
    expect(verdict?.lossCp).toBeGreaterThan(300);
  });

  it('refutes a capture outside MultiPV and measures its loss with one extra search', async () => {
    const { best, verdict } = await check(POISONED_CANNON, [hanging('c@b4', 'black', ['R@b2'])]);
    expect(best.lines.map((line) => line.move)).not.toContain('b2b4');
    expect(verdict?.status).toBe('refuted');
    expect(verdict?.lossCp).toBeGreaterThan(300);
  });

  it('checks a threat by the side not to move with a null move', async () => {
    const { verdict } = await check(HORSE_HANGS_BLACK_TO_MOVE, [hanging('n@a5', 'black', ['R@a0'])]);
    expect(verdict?.status).toBe('confirmed');
    expect(verdict?.line?.[0]).toBe('a0a5');
  });

  it('skips the null move when the side to move is in check', async () => {
    const { verdict } = await check(BLACK_IN_CHECK, [hanging('n@a5', 'black', ['R@a0'])]);
    expect(verdict).toEqual({ status: 'unchecked', reason: 'side-in-check' });
  });

  it('marks a capture the attacker cannot legally play as capture-illegal', async () => {
    // The red chariot on e1 shields Ke0 from the black chariot on e5, so Re1xa1 off the file is illegal.
    const fen = '2bak4/9/9/9/4r4/9/9/9/n3R4/4K4 w';
    const { verdict } = await check(fen, [hanging('n@a1', 'black', ['R@e1'])]);
    expect(verdict).toEqual({ status: 'unchecked', reason: 'capture-illegal' });
  });
});
