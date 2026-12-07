// Puzzle solving rules: move checking against the real puzzle file, attempt scoring, statuses, the next suggestion, wrong-move feedback and hints.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forbiddenTextReason } from '../../scripts/lessons/lesson-schema.js';
import type { Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import { createGame, playMove } from '../../src/game/game-record.js';
import { playerMoveCount, puzzleHints, puzzleTask } from '../../app/puzzles/puzzle-hints.js';
import { attemptOutcome, checkPuzzleMove, puzzleStatuses, suggestPuzzle, wrongMoveFeedback } from '../../app/puzzles/puzzle-run.js';
import type { PuzzleAttempt } from '../../app/storage/storage-schema.js';

const puzzles = JSON.parse(readFileSync(new URL('../../data/puzzles/puzzles.json', import.meta.url), 'utf8')) as Puzzle[];
// Red to move, double cannon: Pháo 2 bình 5 mates.
const doubleCannon: Puzzle = {
  id: 'composed-double-cannon-1',
  fen: '1nbaka3/9/r8/2p6/4C4/7C1/P7P/9/9/3K5 w - - 0 1',
  solution: ['h4e4'],
  themes: ['double-cannon', 'check', 'mate', 'mateIn1'],
  rating: 880,
  difficulty: 1,
  source: { kind: 'composed', pattern: 'double-cannon' },
  mate: true,
};

const attempt = (puzzleId: string, outcome: PuzzleAttempt['outcome'], completed: boolean): PuzzleAttempt => ({
  id: `${puzzleId}-${outcome}-${completed}`,
  puzzleId,
  date: '2026-12-01T10:00:00.000Z',
  outcome,
  completed,
  wrongMoves: outcome === 'solved' ? 0 : 1,
  hintsUsed: 0,
});

describe('checkPuzzleMove', () => {
  it('walks every puzzle in the file: each solution move is correct, replies follow, the last move finishes', () => {
    for (const puzzle of puzzles) {
      let game = createGame(puzzle.fen);
      for (let step = 0; step < puzzle.solution.length; step += 2) {
        const move = puzzle.solution[step] ?? '';
        const check = checkPuzzleMove(puzzle, game, step, move);
        const reply = puzzle.solution[step + 1] ?? null;
        expect(check, `${puzzle.id} step ${step}`).toEqual({ kind: 'correct', reply });
        game = playMove(game, move);
        if (reply) game = playMove(game, reply);
      }
    }
  });

  it('rejects another move that does not mate', () => {
    expect(checkPuzzleMove(doubleCannon, createGame(doubleCannon.fen), 0, 'e5e6')).toEqual({ kind: 'wrong' });
  });

  it('accepts a different move that mates on the spot and finishes the puzzle', () => {
    const variant = { solution: ['e5e6'] }; // pretend the data expected a quiet move
    expect(checkPuzzleMove(variant, createGame(doubleCannon.fen), 0, 'h4e4')).toEqual({ kind: 'correct', reply: null });
  });
});

describe('attemptOutcome', () => {
  it('counts only a clean solve as solved; a wrong move or a hint fails the try', () => {
    expect(attemptOutcome(0, 0)).toBe('solved');
    expect(attemptOutcome(1, 0)).toBe('failed');
    expect(attemptOutcome(0, 1)).toBe('failed');
  });
});

describe('puzzleStatuses and suggestPuzzle', () => {
  it('keeps the best status per puzzle', () => {
    const statuses = puzzleStatuses([attempt('a', 'failed', false), attempt('a', 'failed', true), attempt('b', 'failed', false), attempt('c', 'solved', true), attempt('c', 'failed', false)]);
    expect(Object.fromEntries(statuses)).toEqual({ a: 'completed', b: 'failed', c: 'solved' });
  });

  it('suggests the untried puzzle closest to the rating, then an unfinished one, then none', () => {
    const pool = [
      { id: 'easy', rating: 900 },
      { id: 'mid', rating: 1250 },
      { id: 'hard', rating: 1600 },
    ];
    expect(suggestPuzzle(pool, 1200, new Map())?.id).toBe('mid');
    expect(suggestPuzzle(pool, 1200, new Map([['mid', 'solved']]))?.id).toBe('easy');
    expect(suggestPuzzle(pool, 1200, new Map([['easy', 'solved'], ['mid', 'completed'], ['hard', 'failed']]))?.id).toBe('hard');
    expect(suggestPuzzle(pool, 1200, new Map([['easy', 'solved'], ['mid', 'solved'], ['hard', 'completed']]))).toBeNull();
  });
});

describe('wrongMoveFeedback', () => {
  const start = createGame(doubleCannon.fen);

  it('names the recapture of the moved piece without an engine', () => {
    const feedback = wrongMoveFeedback(doubleCannon, playMove(start, 'e5e7'), 'e5e7', null);
    expect(feedback.text).toBe('Chưa phải đáp án. Đối phương ăn được pháo đỏ bằng nước Xe 1 bình 5.');
    expect(feedback.arrows).toEqual(['a7e7']);
  });

  it('says a quiet move gives the defender time in a mating puzzle', () => {
    expect(wrongMoveFeedback(doubleCannon, playMove(start, 'e5e6'), 'e5e6', null).text).toBe('Chưa phải đáp án. Nước này không chiếu nên đối phương có thời gian chống đỡ.');
  });

  it('uses the engine reply when there is one', () => {
    const after = playMove(start, 'e5e6');
    expect(wrongMoveFeedback(doubleCannon, after, 'e5e6', { move: 'a7a3', mate: null })).toEqual({
      text: 'Chưa phải đáp án. Đối phương sẽ đáp Xe 1 tiến 4 và ăn tốt đỏ. Thế chiếu bí không còn nữa.',
      arrows: ['a7a3'],
    });
    expect(wrongMoveFeedback(doubleCannon, after, 'e5e6', { move: 'a7a4', mate: 2 }).text).toContain('rồi chiếu bí bạn sau 2 nước');
    expect(wrongMoveFeedback(doubleCannon, after, 'e5e6', { move: 'a7a4', mate: -3 }).text).toContain('vẫn thắng nhưng chậm hơn');
  });

  it('ignores an engine reply that is not legal in the position', () => {
    expect(wrongMoveFeedback(doubleCannon, playMove(start, 'e5e6'), 'e5e6', { move: 'a0a1', mate: null }).arrows).toEqual([]);
  });
});

describe('puzzleHints', () => {
  it('asks about the pattern first, then points at the piece, then shows the move as a question', () => {
    const hints = puzzleHints(doubleCannon, createGame(doubleCannon.fen), 0);
    expect(hints.map((h) => h.text)).toEqual([
      'Bạn có nhận ra thế sát Trùng pháo không? Quân nào sẽ chiếu?',
      'Quân được tô sáng làm được việc đó. Nó nên đi đâu?',
      'Nếu đi Pháo 2 bình 5 thì đối phương còn cách nào chống đỡ?',
    ]);
    expect(hints.map((h) => h.squares)).toEqual([['e9'], ['h4'], ['h4', 'e4']]);
    expect(hints[2]?.arrows).toEqual(['h4e4']);
  });

  it('gives three hints without coordinates for every player move of every puzzle', () => {
    for (const puzzle of puzzles) {
      let game = createGame(puzzle.fen);
      puzzle.solution.forEach((move, step) => {
        if (step % 2 === 0) {
          const hints = puzzleHints(puzzle, game, step);
          expect(hints, puzzle.id).toHaveLength(3);
          for (const hint of hints) expect(forbiddenTextReason(hint.text), `${puzzle.id}: ${hint.text}`).toBeNull();
        }
        game = playMove(game, move);
      });
    }
  });
});

describe('puzzleTask', () => {
  const fork = puzzles.find((p) => p.id === 'composed-fork-1');

  it('states a mate in one and a longer win of material with the move count', () => {
    expect(puzzleTask(doubleCannon, 'red')).toBe('Đề bài: chiếu bí Tướng Đen ngay trong 1 nước.');
    expect(fork && [playerMoveCount(fork), puzzleTask(fork, 'red')]).toEqual([
      2,
      'Đề bài: thắng quân trong 2 nước của bạn, tức là ăn được quân mà Đen không gỡ lại được. Không cần chiếu bí. Máy đi các nước đáp của Đen.',
    ]);
    expect(puzzleTask({ solution: ['a', 'b', 'c', 'd', 'e'], mate: true }, 'black')).toBe('Đề bài: chiếu bí Tướng Đỏ trong 3 nước của bạn. Máy đi các nước đáp của Đỏ.');
  });

  it('gives every puzzle a goal it can reach: mate puzzles say mate, the rest win material', () => {
    for (const puzzle of puzzles) {
      expect(puzzle.mate || puzzle.themes.includes('material'), puzzle.id).toBe(true);
      const mateIn = puzzle.themes.map((t) => /^mateIn(\d)$/.exec(t)?.[1]).find((n) => n !== undefined);
      if (mateIn) expect(playerMoveCount(puzzle), puzzle.id).toBe(Number(mateIn));
      expect(forbiddenTextReason(puzzleTask(puzzle, createGame(puzzle.fen).sideToMove)), puzzle.id).toBeNull();
    }
  });
});
