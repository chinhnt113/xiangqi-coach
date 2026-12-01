import { describe, expect, it } from 'vitest';
import { CachedUciEngine } from '../../app/engine/cached-uci-engine.js';
import type { UciTransport } from '../../src/engine/uci-transport.js';

const FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

/** A fake Pikafish that answers every search with one line and counts the searches. */
function fakeTransport(): { transport: UciTransport; searches: () => number } {
  let emit: (line: string) => void = () => {};
  let searches = 0;
  const say = (line: string): void => queueMicrotask(() => emit(line));
  const transport: UciTransport = {
    send(command) {
      if (command === 'uci') say('uciok');
      else if (command === 'isready') say('readyok');
      else if (command.startsWith('go')) {
        searches += 1;
        say('info depth 5 seldepth 5 multipv 1 score cp 20 nodes 1 nps 1 time 1 pv h2e2 h9g7');
        say('bestmove h2e2');
      }
    },
    onLine: (cb) => void (emit = cb),
    onError: () => undefined,
    close: () => undefined,
  };
  return { transport, searches: () => searches };
}

describe('CachedUciEngine', () => {
  it('runs a search once for the same position and options, including concurrent calls', async () => {
    const fake = fakeTransport();
    const engine = new CachedUciEngine(fake.transport);
    const [a, b] = await Promise.all([engine.analyse(FEN, { depth: 5, multipv: 1 }), engine.analyse(`${FEN} `, { depth: 5, multipv: 1 })]);
    expect(a).toBe(b);
    expect(a.lines[0]?.move).toBe('h2e2');
    expect(fake.searches()).toBe(1);
    await engine.analyse(FEN, { depth: 6, multipv: 1 });
    expect(fake.searches()).toBe(2);
  });

  it('forgets the oldest entry beyond its capacity', async () => {
    const fake = fakeTransport();
    const engine = new CachedUciEngine(fake.transport, 2);
    for (const depth of [1, 2, 3]) await engine.analyse(FEN, { depth, multipv: 1 });
    await engine.analyse(FEN, { depth: 3, multipv: 1 });
    expect(fake.searches()).toBe(3);
    await engine.analyse(FEN, { depth: 1, multipv: 1 });
    expect(fake.searches()).toBe(4);
  });

  it('does not remember a failed search', async () => {
    const fake = fakeTransport();
    const engine = new CachedUciEngine(fake.transport);
    const first = engine.analyse('not a fen', { depth: 1, multipv: 1 });
    await expect(first).rejects.toThrow('Invalid xiangqi FEN');
    const second = engine.analyse('not a fen', { depth: 1, multipv: 1 });
    expect(second).not.toBe(first);
    await expect(second).rejects.toThrow('Invalid xiangqi FEN');
    expect(fake.searches()).toBe(0);
  });
});
