// Move and game review over a scripted engine: grades, reasons, the question to ask, and habit counts.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { explainGameReview, explainMoveReview } from '../../src/coach/explain-review.js';
import { reviewGame, START_FEN, type GameReview } from '../../src/coach/game-review.js';
import { reviewMove } from '../../src/coach/move-review.js';
import { createGame, playMoves } from '../../src/game/game-record.js';
import { expectCleanNotes, scriptedEngine, type ScriptedPosition } from './scripted-engine.js';

const LONE_HORSE = '4k4/9/9/9/2n6/9/9/9/9/2RK5';
let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

const review = (fen: string, move: string, positions: ScriptedPosition[], multipv = 5) =>
  reviewMove(fen, move, { oracle, engine: scriptedEngine(oracle, positions), depth: 2, multipv });
const joined = (notes: { text: string }[]): string => notes.map((n) => n.text).join(' ');

describe('reviewMove', () => {
  it('grades ignoring a real threat that the best move answers as a blunder, with the question to ask', async () => {
    const fen = `${LONE_HORSE} b`;
    // MultiPV 1 keeps the king move out of the lines, so the review searches it separately.
    const r = await review(fen, 'e9e8', [
      { fen, moves: { c5b3: { cp: -100, wdl: [100, 500, 400] }, e9e8: { cp: -900, wdl: [0, 0, 1000], pv: ['e9e8', 'd0d1'] } } },
      { fen: `${LONE_HORSE} w`, moves: { c0c5: { cp: 900, wdl: [1000, 0, 0] } } },
    ], 1);
    expect(r.grade).toBe('blunder');
    expect(r.reasons.map((x) => x.kind)).toEqual(['ignored_threat']);
    expect(r.played).toMatchObject({ scoreCp: -900, wdl: [0, 0, 1000], pv: ['e9e8', 'd0d1'] });
    const notes = explainMoveReview(r);
    expectCleanNotes(notes);
    expect(notes.map((n) => n.topic)).toEqual(['grade', 'ignored_threat', 'question']);
    const text = joined(notes);
    expect(text).toMatch(/^Nước 1 \(đen\): Tướng 5 tiến 1\. Sai lầm lớn\. Nước tốt nhất là Mã 3 tiến 2; nước của bạn kém khoảng 8,0 tốt\./);
    expect(text).toMatch(/Bạn bỏ qua mối đe dọa: mã đen đang bị xe đỏ nhắm, mà nước này không cứu nó\./);
    expect(text).toMatch(/Lần sau, trước khi đi hãy hỏi: Đối phương đang dọa ăn quân nào của mình\?$/);
    expect(notes[1]?.squares).toEqual(['c0', 'c5']);
  });

  it('grades passing up a verified free piece as a missed capture', async () => {
    const fen = `${LONE_HORSE} w`;
    const r = await review(fen, 'd0d1', [{ fen, moves: { c0c5: { cp: 900, wdl: [1000, 0, 0] }, d0d1: { cp: 0, wdl: [100, 800, 100], pv: ['d0d1', 'e9e8'] } } }]);
    expect(r.grade).toBe('blunder');
    expect(r.reasons.map((x) => x.kind)).toEqual(['missed_capture']);
    const notes = explainMoveReview(r);
    expectCleanNotes(notes);
    // The played move keeps the game level, so the coach tells it as a missed chance with the engine's line after it.
    expect(notes.map((n) => n.topic)).toEqual(['grade', 'missed_capture', 'question']);
    expect(joined(notes)).toMatch(/^Nước 1 \(đỏ\): Tướng 6 tiến 1\. Bỏ lỡ cơ hội\. Nước của bạn không làm hỏng thế cờ, nhưng Xe 7 tiến 5 được hơn khoảng 9,0 tốt\. Biến của engine sau nước của bạn: /);
    expect(joined(notes)).toMatch(/Bạn bỏ lỡ: xe đỏ ăn được mã đen bằng Xe 7 tiến 5, vì không có quân nào bảo vệ\. Engine đã xác nhận nước ăn này tốt\./);
  });

  it('keeps the blunder label when the move that skipped a capture is also well below the best move that does not capture', async () => {
    const fen = `${LONE_HORSE} w`;
    // A quiet rook move keeps most of the advantage; the king move throws it away as well as the capture.
    const r = await review(fen, 'd0d1', [{ fen, moves: { c0c5: { cp: 900, wdl: [1000, 0, 0] }, c0c1: { cp: 600, wdl: [950, 50, 0] }, d0d1: { cp: 0, wdl: [100, 800, 100] } } }]);
    expect(r.reasons.map((x) => x.kind)).toEqual(['missed_capture']);
    expect(r.missedChance).toBe(false);
    expect(joined(explainMoveReview(r))).toMatch(/Sai lầm lớn\. Nước tốt nhất là Xe 7 tiến 5; nước của bạn kém khoảng 9,0 tốt\./);
  });

  it('tells a missed chance when the move is within half a pawn of the best move that does not capture', async () => {
    const fen = `${LONE_HORSE} w`;
    const r = await review(fen, 'd0d1', [{ fen, moves: { c0c5: { cp: 900, wdl: [1000, 0, 0] }, c0c1: { cp: 50, wdl: [150, 750, 100] }, d0d1: { cp: 0, wdl: [100, 800, 100] } } }]);
    expect([r.grade, r.missedChance]).toEqual(['blunder', true]);
  });

  it('still grades dropping a horse as a blunder in a decided game', async () => {
    // Both lines read as a sure win, so WDL alone would call the move fine.
    const r = await review(START_FEN, 'a3a4', [
      { fen: START_FEN, moves: { h2e2: { cp: 900, wdl: [1000, 0, 0], pv: ['h2e2', 'h9g7'] }, a3a4: { cp: 500, wdl: [1000, 0, 0], pv: ['a3a4', 'b7b0'] } } },
    ]);
    expect(r.decided).toBe(true);
    expect(r.grade).toBe('blunder');
    expect(r.reasons.map((x) => x.kind)).toEqual(['loses_material']);
    expect(joined(explainMoveReview(r))).toMatch(/đen Pháo 2 tiến 7 \(ăn mã\): bạn mất 4 điểm quân/);
  });

  it('caps a pure cp loss at inaccuracy in a decided game', async () => {
    const r = await review(START_FEN, 'a3a4', [
      { fen: START_FEN, moves: { h2e2: { cp: 900, wdl: [1000, 0, 0] }, a3a4: { cp: 500, wdl: [990, 10, 0] } } },
    ]);
    expect([r.decided, r.grade]).toEqual([true, 'inaccuracy']);
  });

  it('grades walking into mate as a blunder and missing a mate as a mistake', async () => {
    const fen = `${LONE_HORSE} w`;
    const allowed = await review(fen, 'd0d1', [{ fen, moves: { c0c5: 300, d0d1: { mate: -2, pv: ['d0d1', 'c5d3'] } } }]);
    expect(allowed.grade).toBe('blunder');
    expect(allowed.reasons.map((x) => x.kind)).toContain('allows_mate');
    expect(joined(explainMoveReview(allowed))).toMatch(/Nước này để đối phương chiếu bí trong 2 nước/);
    const missed = await review(fen, 'd0d1', [{ fen, moves: { c0c5: { mate: 3, pv: ['c0c5', 'e9e8'] }, d0d1: 0 } }]);
    expect(missed.grade).toBe('mistake');
    expect(missed.reasons.map((x) => x.kind)).toContain('missed_mate');
    expect(joined(explainMoveReview(missed))).toMatch(/Bỏ lỡ cơ hội\. Nước của bạn không làm hỏng thế cờ, nhưng Xe 7 tiến 5 quyết định được ván cờ\./);
  });

  it('rejects an illegal move', async () => {
    await expect(review(START_FEN, 'e0e2', [])).rejects.toThrow(/Illegal move e0e2/);
  });
});

describe('reviewMove of a move that ends the game', () => {
  // A lone red chariot against the black general; Red checked with every move, so i8i9 is the third perpetual check and loses.
  const game = () => playMoves(createGame('3k5/9/9/9/9/9/9/9/9/4K3R w - - 0 1'), ['i0i9', 'd9d8', 'i9i8', 'd8d9', 'i8i9', 'd9d8', 'i9i8', 'd8d9']);
  const reviewPerpetual = (others: { mate?: number; cp?: number; wdl: [number, number, number] }) => {
    const g = game();
    const engine = scriptedEngine(oracle, [{ fen: g.fen, moves: { i8i7: others, i8i6: others } }]);
    return reviewMove(g.fen, 'i8i9', { oracle, engine, depth: 2, multipv: 5, game: g });
  };

  it('grades a perpetual-check loss as a blunder when another move plays on', async () => {
    const r = await reviewPerpetual({ cp: 300, wdl: [700, 250, 50] });
    expect(r.grade).toBe('blunder');
    expect(r.reasons[0]).toEqual({ kind: 'ends_game', reason: 'perpetual_check' });
  });

  it('does not call it a blunder when every other move is mated anyway', async () => {
    const r = await reviewPerpetual({ mate: -5, wdl: [0, 0, 1000] });
    expect(r.grade).not.toBe('blunder');
    expect(r.grade).not.toBe('mistake');
  });
});

describe('reviewGame', () => {
  it('gives the best move no reasons, counts grades, and rejects an illegal move by ply', async () => {
    const engine = scriptedEngine(oracle, [{ fen: START_FEN, moves: { h2e2: { cp: 30, wdl: [100, 850, 50] } } }]);
    const game = await reviewGame(['h2e2', 'h9g7'], { oracle, engine, depth: 2, side: 'red' });
    expect(game.reviews.map((r) => [r.ply, r.grade, r.reasons.length])).toEqual([[1, 'best', 0]]);
    expect(game.grades.best).toBe(1);
    expect(game.habits).toEqual([]);
    expect(explainMoveReview(game.reviews[0]!)).toEqual([{ topic: 'grade', text: 'Nước 1 (đỏ): Pháo 2 bình 5. Nước tốt nhất.', squares: ['h2', 'e2'] }]);
    await expect(reviewGame(['h2e2', 'h2e2'], { oracle, engine, depth: 2 })).rejects.toThrow(/Illegal move h2e2 at ply 2/);
  });

  it('names the recurring habits with the question to practise', () => {
    const game: GameReview = {
      reviews: [],
      grades: { best: 3, good: 1, inaccuracy: 0, mistake: 1, blunder: 2 },
      habits: [
        { kind: 'ignored_threat', plies: [6, 14], moveNumbers: [3, 7] },
        { kind: 'positional', plies: [9], moveNumbers: [5] },
      ],
    };
    const notes = explainGameReview(game);
    expectCleanNotes(notes);
    expect(notes.map((n) => n.text)).toEqual([
      'Tổng kết: 3 nước tốt nhất, 1 nước tốt, 0 nước chưa chính xác, 1 sai lầm, 2 sai lầm lớn.',
      'Thói quen cần sửa: bỏ qua mối đe dọa (2 lần, ở nước 3, 7). Câu hỏi cần tập: Đối phương đang dọa ăn quân nào của mình?',
      'Thói quen cần sửa: nước đi thiếu mục đích (1 lần, ở nước 5). Câu hỏi cần tập: Nước này làm quân nào của mình hoạt động tốt hơn?',
    ]);
  });

  it('counts a missed chance apart from the blunders in the summary', async () => {
    const fen = `${LONE_HORSE} w`;
    const missed = await review(fen, 'd0d1', [{ fen, moves: { c0c5: { cp: 900, wdl: [1000, 0, 0] }, d0d1: { cp: 0, wdl: [100, 800, 100] } } }]);
    const game: GameReview = { reviews: [{ ...missed, ply: 1 }], grades: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 1 }, habits: [] };
    expect(explainGameReview(game)[0]?.text).toBe('Tổng kết: 0 nước tốt nhất, 0 nước tốt, 0 nước chưa chính xác, 0 sai lầm, 0 sai lầm lớn, 1 lần bỏ lỡ cơ hội.');
  });
});
