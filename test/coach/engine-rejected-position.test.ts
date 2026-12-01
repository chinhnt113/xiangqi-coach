// A position Pikafish refuses must fail the search. Native Pikafish exits on it; the WASM build prints the same CRITICAL ERROR, keeps running and would search the previous position. The fake transport below behaves like the WASM build.
import { afterAll, describe, expect, it } from 'vitest';
import { createNativeTransport } from '../../src/engine/native-transport.js';
import { EngineSearchError, UciEngine } from '../../src/engine/uci-engine.js';
import type { UciTransport } from '../../src/engine/uci-transport.js';

const THREE_ADVISORS = '4k4/9/9/9/9/9/9/3A5/4A4/3AK4 w';
const LONE_GENERALS = '4k4/9/9/9/9/9/9/9/9/3K5 w';

function fakeWasmTransport(): UciTransport & { sent: string[] } {
  const sent: string[] = [];
  let emit: (line: string) => void = () => {};
  let position = '';
  const say = (line: string): void => queueMicrotask(() => emit(line));
  return {
    sent,
    send(line) {
      sent.push(line);
      if (line === 'uci') say('uciok');
      if (line === 'isready') say('readyok');
      if (line.startsWith('position fen ')) {
        if (line.includes('3A5/4A4/3AK4')) say(`info string CRITICAL ERROR: Command \`${line}\` failed. Reason: Unsupported position.`);
        else position = line;
      }
      if (line.startsWith('go')) {
        say(`info depth 1 seldepth 1 multipv 1 score cp ${position ? 10 : 0} wdl 100 800 100 nodes 1 nps 1 time 1 pv d0e0`);
        say('bestmove d0e0');
      }
    },
    onLine: (cb) => void (emit = cb),
    onError: () => {},
    close: () => {},
  };
}

describe('UciEngine on a position the engine refuses', () => {
  it('fails the search with the engine line, never searches it, and stays usable', async () => {
    const transport = fakeWasmTransport();
    const engine = new UciEngine(transport);
    const error: unknown = await engine.analyse(THREE_ADVISORS, { depth: 1, multipv: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineSearchError);
    // The FEN stays out of the message, so a UI that shows it by mistake prints no position.
    expect((error as EngineSearchError).message).toMatch(/CRITICAL ERROR.*Unsupported position/);
    expect((error as EngineSearchError).message).not.toContain('/');
    expect((error as EngineSearchError).fen).toBe(THREE_ADVISORS);
    expect(transport.sent.filter((line) => line.startsWith('go'))).toEqual([]);
    const result = await engine.analyse(LONE_GENERALS, { depth: 1, multipv: 1 });
    expect(result.lines.map((line) => [line.move, line.scoreCp, line.wdl])).toEqual([['d0e0', 10, [100, 800, 100]]]);
  });

  it('clears the hash before every search', async () => {
    const transport = fakeWasmTransport();
    const engine = new UciEngine(transport);
    await engine.analyse(LONE_GENERALS, { depth: 1, multipv: 1 });
    await engine.analyse(LONE_GENERALS, { depth: 1, multipv: 1 });
    const searches = transport.sent.filter((line) => line === 'ucinewgame' || line.startsWith('go'));
    expect(searches).toEqual(['ucinewgame', 'go depth 1', 'ucinewgame', 'go depth 1']);
  });
});

describe.skipIf(!process.env.PIKAFISH_BIN)('native Pikafish on a position it refuses', () => {
  let engine: UciEngine | null = null;
  afterAll(() => engine?.close());

  it('fails the search with the CRITICAL ERROR line instead of a bare exit', async () => {
    engine = new UciEngine(createNativeTransport()); // the process exits on this FEN, so the engine is not shared
    await expect(engine.analyse(THREE_ADVISORS, { depth: 1, multipv: 1 })).rejects.toThrow(/CRITICAL ERROR/);
  });
});
