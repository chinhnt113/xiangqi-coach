// Lines below were printed by native Pikafish (commit 0e96399) with UCI_ShowWDL true, unless noted.
import { describe, expect, it } from 'vitest';
import { parseInfoLine, recordDeepest, type InfoLine } from '../src/engine/parse-info-line.js';

// Midgame FEN r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b, go depth 14, MultiPV 5.
const MULTIPV_5_DEPTH_13_RANK_4 =
  'info depth 13 seldepth 18 multipv 4 score cp -38 wdl 8 892 100 nodes 98314 nps 1724807 hashfull 24 tbhits 0 time 57 pv h7i7 g3g4 b7a7 b0c2 a9b9 a0b0 b9b5 i0h0';
const MULTIPV_5_DEPTH_14 = [
  'info depth 14 seldepth 18 multipv 1 score cp -27 wdl 11 917 72 nodes 128986 nps 1719813 hashfull 34 tbhits 0 time 75 pv b7a7 b0c2 a9b9 i0h0 i9h9 a0b0 b9b5 b2a2 b5b0 c2b0 g6g5 h0h6 h7h8 b0c2',
  'info depth 14 seldepth 20 multipv 2 score cp -28 wdl 11 916 73 nodes 128986 nps 1719813 hashfull 34 tbhits 0 time 75 pv g6g5 i0h0 i9h9 h0h6 h7i7 h6g6 i7i8 b0c2 a9a8 e3e4 i8g8 g6f6 g5g4 g3g4',
  'info depth 14 seldepth 16 multipv 3 score cp -29 wdl 11 913 76 nodes 128986 nps 1719813 hashfull 34 tbhits 0 time 75 pv i9h9 i0h0 g6g5 b2b4 b7b5 h0h6 h7i7 h6h9 g7h9 b0c2 b5a5 a0b0 a5b5 b0a0 c9e7',
  'info depth 14 seldepth 17 multipv 4 score cp -38 wdl 8 889 103 nodes 128986 nps 1719813 hashfull 34 tbhits 0 time 75 pv h7i7 b0c2 i9h9 g3g4 a9a8 b2a2 b7b8 i0i1 b8g8',
  'info depth 14 seldepth 16 multipv 5 score cp -57 wdl 4 816 180 nodes 128986 nps 1719813 hashfull 34 tbhits 0 time 75 pv b7b8 g3g4 b8g8 b2b7 g9e7 b0c2',
];
// 3k5/9/9/9/9/9/9/9/9/RR2K4 w: Red mates in one; with Black to move, Black is mated after d9d8.
const MATE_IN_ONE = 'info depth 10 seldepth 2 multipv 1 score mate 1 wdl 1000 0 0 nodes 228 nps 228000 hashfull 0 tbhits 0 time 1 pv b0d0';
const MATED_IN_ONE = 'info depth 8 seldepth 3 multipv 1 score mate -1 wdl 0 0 1000 nodes 17 nps 17000 hashfull 0 tbhits 0 time 1 pv d9d8 b0d0';
// Aspiration re-search lines from a 9 s midgame search.
const LOWERBOUND = 'info depth 32 seldepth 51 multipv 1 score cp -15 lowerbound wdl 17 935 48 nodes 10227536 nps 1496128 hashfull 999 tbhits 0 time 6836 pv g6g5';
// Same format with the other bound keyword (Pikafish prints both the same way).
const UPPERBOUND = 'info depth 32 seldepth 51 multipv 1 score cp -19 upperbound wdl 15 934 51 nodes 10227536 nps 1496128 hashfull 999 tbhits 0 time 6836 pv g6g5';

describe('parseInfoLine', () => {
  it('parses a centipawn MultiPV line with WDL', () => {
    expect(parseInfoLine(MULTIPV_5_DEPTH_13_RANK_4)).toEqual({
      depth: 13,
      multipv: 4,
      scoreCp: -38,
      mate: null,
      wdl: [8, 892, 100],
      pv: ['h7i7', 'g3g4', 'b7a7', 'b0c2', 'a9b9', 'a0b0', 'b9b5', 'i0h0'],
    });
  });

  it('parses positive and negative mate scores', () => {
    expect(parseInfoLine(MATE_IN_ONE)).toMatchObject({ depth: 10, scoreCp: null, mate: 1, wdl: [1000, 0, 0], pv: ['b0d0'] });
    expect(parseInfoLine(MATED_IN_ONE)).toMatchObject({ depth: 8, scoreCp: null, mate: -1, wdl: [0, 0, 1000], pv: ['d9d8', 'b0d0'] });
  });

  it('ignores lowerbound and upperbound lines', () => {
    expect(parseInfoLine(LOWERBOUND)).toBeNull();
    expect(parseInfoLine(UPPERBOUND)).toBeNull();
  });

  it('ignores non-result output', () => {
    for (const line of [
      'info string NNUE evaluation using pikafish.nnue (61MiB, (62083, 1024, 32, 32, 1))',
      'info depth 33 currmove g6g5 currmovenumber 1',
      'info depth 0 score mate 0',
      'bestmove b7a7 ponder b0c2',
      'readyok',
      '',
    ]) {
      expect(parseInfoLine(line)).toBeNull();
    }
  });

  it('parses lines without WDL and defaults multipv to 1', () => {
    expect(parseInfoLine('info depth 5 score cp 12 nodes 900 pv h2e2 h9g7')).toEqual({
      depth: 5,
      multipv: 1,
      scoreCp: 12,
      mate: null,
      wdl: null,
      pv: ['h2e2', 'h9g7'],
    });
  });

  it('rejects malformed numbers', () => {
    expect(parseInfoLine('info depth x multipv 1 score cp 10 pv h2e2')).toBeNull();
    expect(parseInfoLine('info depth 3 multipv 0 score cp 10 pv h2e2')).toBeNull();
    expect(parseInfoLine('info depth 3 score cp 10 wdl 1 2 pv h2e2')).toBeNull();
  });
});

describe('recordDeepest', () => {
  const record = (lines: string[]): Map<number, InfoLine> => {
    const table = new Map<number, InfoLine>();
    for (const line of lines) {
      const info = parseInfoLine(line);
      if (info) recordDeepest(table, info);
    }
    return table;
  };

  it('keeps the deepest line per MultiPV rank', () => {
    const table = record([MULTIPV_5_DEPTH_13_RANK_4, ...MULTIPV_5_DEPTH_14]);
    expect([...table.keys()].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(table.get(4)?.depth).toBe(14);
    expect(table.get(4)?.scoreCp).toBe(-38);
    expect(table.get(4)?.wdl).toEqual([8, 889, 103]);
    expect([1, 2, 3, 4, 5].map((rank) => table.get(rank)?.pv[0])).toEqual(['b7a7', 'g6g5', 'i9h9', 'h7i7', 'b7b8']);
  });

  it('does not replace a deeper line with a shallower one, and ignores bound lines', () => {
    const table = record([MULTIPV_5_DEPTH_14[3] ?? '', MULTIPV_5_DEPTH_13_RANK_4, LOWERBOUND]);
    expect(table.get(4)?.depth).toBe(14);
    expect(table.has(1)).toBe(false);
  });

  it('lets a newer line of the same depth win', () => {
    const newer = 'info depth 14 seldepth 18 multipv 1 score cp -25 wdl 12 918 70 nodes 130000 nps 1719813 hashfull 34 tbhits 0 time 80 pv g6g5 i0h0';
    const table = record([MULTIPV_5_DEPTH_14[0] ?? '', newer]);
    expect(table.get(1)?.pv[0]).toBe('g6g5');
  });
});
