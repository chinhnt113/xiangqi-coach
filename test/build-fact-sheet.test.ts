// Fact sheet builder tests with inline fake detectors. The native block runs against real Pikafish and is skipped when PIKAFISH_BIN is unset.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { createNativeTransport } from '../src/engine/native-transport.js';
import { UciEngine } from '../src/engine/uci-engine.js';
import { buildFactSheet } from '../src/fact-sheet/build-fact-sheet.js';
import type { Detector } from '../src/fact-sheet/fact-types.js';

const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';
// Black to move, a chariot and a horse up.
const BLACK_WINNING = '2bakab2/9/9/9/nr7/9/9/9/9/R2K5 b';

const openFiles: Detector = () => [
  { type: 'openFile', file: 'b', status: 'open', chariots: [], tags: [] },
  { type: 'openFile', file: 'e', status: 'open', chariots: [], tags: ['central'] },
];
const pins: Detector = () => [{ type: 'pin', kind: 'line', pinned: 'n@e7', pinner: 'C@e2', centralFile: true }];
const hangingHorse: Detector = () => [
  {
    type: 'hangingPiece', piece: 'n@a5', side: 'black', attackers: ['R@a0'], defenders: ['r@b5'], valueAtStake: 4,
    engine: { status: 'unchecked', reason: 'pending' },
  },
];

let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('buildFactSheet without an engine', () => {
  it('assigns ids f1..fn in detector order and counts material', async () => {
    const sheet = await buildFactSheet(`  ${START_FEN} `, { oracle, engine: null, detectors: [openFiles, pins] });
    expect(sheet.fen).toBe(`${START_FEN} - - 0 1`); // canonical: the FEN the engine and detectors read
    expect(sheet.sideToMove).toBe('red');
    expect(sheet.engine).toBeNull();
    expect(sheet.facts.map((fact) => `${fact.id}:${fact.type}`)).toEqual(['f1:openFile', 'f2:openFile', 'f3:pin']);
    // 2 chariots 18 + 2 horses 8 + 2 cannons 9 + 2 advisors 4 + 2 elephants 4 + 5 soldiers 5 = 48
    expect(sheet.material).toEqual({ red: 48, black: 48 });
  });

  it('marks threats unchecked with reason no-engine', async () => {
    const sheet = await buildFactSheet(BLACK_WINNING, { oracle, engine: null, detectors: [hangingHorse] });
    expect(sheet.facts[0]).toMatchObject({ id: 'f1', engine: { status: 'unchecked', reason: 'no-engine' } });
  });

  it('rejects a FEN with a trailing moves list, which Pikafish would play before analysing', async () => {
    await expect(buildFactSheet(`${START_FEN} - - 0 1 moves h2e2`, { oracle, engine: null, detectors: [] })).rejects.toThrow('Invalid xiangqi FEN');
  });

  it('rejects an illegal FEN with a clear error', async () => {
    await expect(buildFactSheet('not a fen', { oracle, engine: null, detectors: [] })).rejects.toThrow(/Invalid xiangqi FEN/);
    // Parses as a board but has two red generals.
    const twoGenerals = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBKKABNR w';
    await expect(buildFactSheet(twoGenerals, { oracle, engine: null, detectors: [] })).rejects.toThrow(/Invalid xiangqi FEN/);
  });
});

describe.skipIf(!process.env.PIKAFISH_BIN)('buildFactSheet with native Pikafish', () => {
  let engine: UciEngine;
  beforeAll(() => {
    engine = new UciEngine(createNativeTransport());
  });
  afterAll(() => engine.close());

  it("reports the evaluation from Red's point of view when Black is to move", async () => {
    const sheet = await buildFactSheet(BLACK_WINNING, { oracle, engine, detectors: [hangingHorse], depth: 10 });
    const top = sheet.engine?.lines[0];
    const eval_ = sheet.engine?.evalRedPov;
    expect(sheet.sideToMove).toBe('black');
    expect(sheet.engine?.depth).toBeGreaterThanOrEqual(1);
    expect(sheet.engine?.lines.length).toBeGreaterThan(0);
    // Black is winning: positive for the side to move, negative for Red.
    expect(top?.scoreCp ?? top?.mate).toBeGreaterThan(0);
    expect(eval_?.cp ?? eval_?.mate).toBeLessThan(0);
    expect(eval_?.cp).toBe(top?.scoreCp === null ? null : -(top?.scoreCp ?? 0));
    expect(eval_?.wdl).toEqual(top?.wdl ? [top.wdl[2], top.wdl[1], top.wdl[0]] : null);
    expect(sheet.material).toEqual({ red: 9, black: 2 + 2 + 2 + 2 + 4 + 9 });
    // Red's capture is checked with a null move; Rb5 recaptures, so it is not confirmed.
    expect(sheet.facts[0]).toMatchObject({ id: 'f1', type: 'hangingPiece' });
    expect(sheet.facts[0] && 'engine' in sheet.facts[0] ? sheet.facts[0].engine.status : null).toBe('refuted');
  });
});
