// UCI client tests. The native block runs against real Pikafish and is skipped when PIKAFISH_BIN is unset (see README, Engine).
import { afterAll, describe, expect, it } from 'vitest';
import { createNativeTransport } from '../src/engine/native-transport.js';
import { UciEngine, redPov } from '../src/engine/uci-engine.js';
import type { UciTransport } from '../src/engine/uci-transport.js';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { createRulesOracle } from '../src/board/rules-oracle.js';

const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';
const MIDGAME_FEN = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b';
const UCI_MOVE = /^[a-i][0-9][a-i][0-9]$/;

describe('redPov', () => {
  it('keeps Red-to-move scores and flips Black-to-move scores, including WDL', () => {
    const line = { scoreCp: -27, mate: null, wdl: [11, 917, 72] as [number, number, number] };
    expect(redPov(line, 'w')).toEqual(line);
    expect(redPov(line, 'b')).toEqual({ scoreCp: 27, mate: null, wdl: [72, 917, 11] });
    expect(redPov({ scoreCp: null, mate: -1 }, 'b')).toEqual({ scoreCp: null, mate: 1 });
    expect(redPov({ scoreCp: 0, mate: null }, 'b').scoreCp).toBe(0);
  });
});

describe('UciEngine without an engine process', () => {
  // Transport that records commands and lets the test play the engine's side.
  const fakeTransport = () => {
    const sent: string[] = [];
    let emitError: (error: Error) => void = () => {};
    const transport: UciTransport = {
      send: (line) => void sent.push(line),
      onLine: () => {},
      onError: (cb) => void (emitError = cb),
      close: () => {},
    };
    return { transport, sent, fail: (error: Error) => emitError(error) };
  };

  it('rejects bad input before sending anything', async () => {
    const { transport, sent } = fakeTransport();
    const engine = new UciEngine(transport);
    await expect(engine.analyse('not a fen', { depth: 5, multipv: 1 })).rejects.toThrow(/Invalid xiangqi FEN/);
    await expect(engine.analyse(`${START_FEN}\nquit`, { depth: 5, multipv: 1 })).rejects.toThrow(/Invalid xiangqi FEN/);
    await expect(engine.analyse(START_FEN, { multipv: 1 })).rejects.toThrow(/depth or movetime/);
    await expect(engine.analyse(START_FEN, { depth: 5, multipv: 0 })).rejects.toThrow(/multipv/);
    expect(sent).toEqual([]);
  });

  it('rejects the running search and later ones when the transport fails', async () => {
    const { transport, fail } = fakeTransport();
    const engine = new UciEngine(transport);
    const running = engine.analyse(START_FEN, { depth: 5, multipv: 1 });
    await Promise.resolve();
    fail(new Error('Pikafish exited (code 1, signal null)'));
    await expect(running).rejects.toThrow(/exited/);
    await expect(engine.analyse(START_FEN, { depth: 5, multipv: 1 })).rejects.toThrow(/exited/);
  });
});

describe.skipIf(!process.env.PIKAFISH_BIN)('UciEngine with native Pikafish', () => {
  const engines: UciEngine[] = [];
  const start = (options?: ConstructorParameters<typeof UciEngine>[1]): UciEngine => {
    const engine = new UciEngine(createNativeTransport(), options);
    engines.push(engine);
    return engine;
  };
  afterAll(() => engines.forEach((engine) => engine.close()));

  it('analyses the start position at depth 12 with MultiPV 3', async () => {
    const result = await start().analyse(START_FEN, { depth: 12, multipv: 3 });
    expect(result.fen).toBe(START_FEN);
    expect(result.depth).toBe(12);
    expect(result.lines.map((line) => line.rank)).toEqual([1, 2, 3]);
    const moves = result.lines.map((line) => line.move);
    expect(new Set(moves).size).toBe(3);
    const oracle = createRulesOracle(await loadFfishNode());
    const legal = new Set(oracle.legalMoves(START_FEN));
    for (const line of result.lines) {
      expect(line.move).toMatch(UCI_MOVE);
      expect(legal.has(line.move)).toBe(true);
      expect(line.pv[0]).toBe(line.move);
      expect(line.pv.every((move) => UCI_MOVE.test(move))).toBe(true);
      // The whole principal variation must replay legally from the start position.
      expect(() => oracle.playMoves(START_FEN, line.pv)).not.toThrow();
      expect(line.scoreCp).not.toBeNull();
      expect(line.wdl?.reduce((sum, value) => sum + value, 0)).toBe(1000);
    }
  });

  it('serializes concurrent searches on one engine', async () => {
    const engine = start();
    const [first, second] = await Promise.all([
      engine.analyse(START_FEN, { depth: 8, multipv: 2 }),
      engine.analyse(MIDGAME_FEN, { movetime: 300, multipv: 1 }),
    ]);
    expect(first.fen).toBe(START_FEN);
    expect(first.lines).toHaveLength(2);
    expect(second.fen).toBe(MIDGAME_FEN);
    expect(second.lines).toHaveLength(1);
  });

  it('stops and rejects a search that exceeds its timeout, then keeps working', async () => {
    const engine = start({ depthTimeoutMs: 300 });
    const started = Date.now();
    await expect(engine.analyse(MIDGAME_FEN, { depth: 60, multipv: 1 })).rejects.toThrow(/timed out after 300 ms/);
    expect(Date.now() - started).toBeLessThan(2000);
    // The stopped search's late bestmove must not end the next search.
    const next = await engine.analyse(START_FEN, { depth: 6, multipv: 2 });
    expect(next.fen).toBe(START_FEN);
    expect(next.depth).toBe(6);
    expect(next.lines).toHaveLength(2);
  });

  it('reports no lines when the side to move is mated', async () => {
    // Black king d9 faces Red rooks after b0d0; Black has no legal move.
    const result = await start().analyse('3k5/9/9/9/9/9/9/9/9/R2RK4 b', { depth: 4, multipv: 1 });
    expect(result).toEqual({ fen: '3k5/9/9/9/9/9/9/9/9/R2RK4 b', depth: 0, lines: [] });
  });
});
