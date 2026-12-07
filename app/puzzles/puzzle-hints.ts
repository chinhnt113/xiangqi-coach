// Vietnamese labels for puzzle themes and difficulty, and the hints of a puzzle.
//
// The puzzle file carries no hint text, so hints come from its data: the themes, the mating pattern and the solution; the task (goal and move count) is puzzleTask. They are coach questions, revealed one at a time, each with squares to highlight: first the idea (what kind of blow to look for), then the piece that strikes, last the move itself as a question, so the player is never stuck.

import { squareName, type Side } from '../../src/board/board-types.js';
import { HABITS, moveToVietnamese } from '../../src/coach/index.js';
import type { Game } from '../../src/game/game-record.js';
import { MATING_PATTERNS, type MatingPattern, type Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import { SIDE_LABEL } from '../ui/vietnamese-labels.js';

export const THEME_LABEL: Readonly<Record<string, string>> = {
  mate: 'Chiếu bí',
  mateIn1: 'Chiếu bí 1 nước',
  mateIn2: 'Chiếu bí 2 nước',
  mateIn3: 'Chiếu bí 3 nước',
  mateIn4: 'Chiếu bí 4 nước',
  mateIn5: 'Chiếu bí 5 nước',
  mateIn6: 'Chiếu bí 6 nước',
  material: 'Lợi quân',
  capture: 'Ăn quân',
  check: 'Chiếu',
  fork: 'Bắt đôi',
  pin: 'Ghim quân',
  'cannon-screen': 'Đòn ngòi pháo',
  'discovered-check': 'Chiếu mở',
  'remove-defender': 'Diệt quân bảo vệ',
  'trapped-piece': 'Quân bị nhốt',
  sacrifice: 'Thí quân',
  'quiet-move': 'Nước êm',
  ...Object.fromEntries(Object.entries(MATING_PATTERNS).map(([id, pattern]) => [id, `Thế sát ${pattern.vi}`])),
};

export const DIFFICULTY_LABEL: Readonly<Record<Puzzle['difficulty'], string>> = { 1: 'Rất dễ', 2: 'Dễ', 3: 'Vừa', 4: 'Khó', 5: 'Rất khó' };

/** Questions for the tactical themes, most telling first; the first theme a puzzle has is asked. */
const THEME_QUESTIONS: readonly (readonly [string, string])[] = [
  ['discovered-check', 'Nếu dời một quân đi chỗ khác, quân nào đứng sau nó sẽ chiếu Tướng?'],
  ['fork', 'Có nước nào đánh hai quân của đối phương cùng một lúc không?'],
  ['pin', 'Quân nào của đối phương không dám chạy vì sẽ hở quân đứng sau?'],
  ['cannon-screen', 'Pháo của bạn có ngòi nào để chiếu hoặc ăn quân không?'],
  ['remove-defender', 'Quân nào đang bảo vệ mục tiêu, và bạn có diệt được nó không?'],
  ['trapped-piece', 'Quân nào của đối phương không còn đường chạy?'],
  ['sacrifice', 'Có đáng thí một quân để mở đường cho quân khác không?'],
  ['quiet-move', 'Không phải nước nào cũng chiếu hay ăn quân. Nước nào chuẩn bị đòn quyết định?'],
];

export interface PuzzleHint {
  readonly text: string;
  readonly squares: readonly string[];
  readonly arrows: readonly string[];
}

function generalSquare(game: Game, side: Game['sideToMove']): string[] {
  const index = game.board.cells.findIndex((piece) => piece?.kind === 'general' && piece.side === side);
  return index < 0 ? [] : [squareName(index)];
}

function ideaQuestion(puzzle: Pick<Puzzle, 'themes' | 'source' | 'mate'>): string {
  const pattern = puzzle.source.pattern as MatingPattern | undefined;
  if (pattern && pattern in MATING_PATTERNS) return `Bạn có nhận ra thế sát ${MATING_PATTERNS[pattern].vi} không? Quân nào sẽ chiếu?`;
  const theme = THEME_QUESTIONS.find(([id]) => puzzle.themes.includes(id));
  if (theme) return theme[1];
  if (puzzle.mate) return HABITS.missed_mate.question;
  if (puzzle.themes.includes('material') || puzzle.themes.includes('capture')) return HABITS.missed_capture.question;
  return 'Có nước chiếu nào buộc đối phương phải đỡ không?';
}

/** The player's moves in the solution, which starts and ends on a player move. */
export function playerMoveCount(puzzle: Pick<Puzzle, 'solution'>): number {
  return Math.ceil(puzzle.solution.length / 2);
}

/**
 * The task, shown from the start and while solving: the goal (mate, or winning material without mate) and how many moves the player makes. Every puzzle is one of the two: mate puzzles carry mate, the others the material theme. The tactic (fork, pin, ...) is left to the first hint, so the task does not give the idea away.
 */
export function puzzleTask(puzzle: Pick<Puzzle, 'solution' | 'mate'>, side: Side): string {
  const n = playerMoveCount(puzzle);
  const enemy = SIDE_LABEL[side === 'red' ? 'black' : 'red'];
  const within = n === 1 ? 'ngay trong 1 nước' : `trong ${n} nước của bạn`;
  const replies = n === 1 ? '' : ` Máy đi các nước đáp của ${enemy}.`;
  return puzzle.mate
    ? `Đề bài: chiếu bí Tướng ${enemy} ${within}.${replies}`
    : `Đề bài: thắng quân ${within}, tức là ăn được quân mà ${enemy} không gỡ lại được. Không cần chiếu bí.${replies}`;
}

/** The three hints for the player's move at `step`; `game` is the position before it. */
export function puzzleHints(puzzle: Pick<Puzzle, 'themes' | 'source' | 'mate' | 'solution'>, game: Game, step: number): PuzzleHint[] {
  const move = puzzle.solution[step];
  if (!move) return [];
  const enemy = game.sideToMove === 'red' ? 'black' : 'red';
  return [
    { text: ideaQuestion(puzzle), squares: puzzle.mate ? generalSquare(game, enemy) : [], arrows: [] },
    { text: 'Quân được tô sáng làm được việc đó. Nó nên đi đâu?', squares: [move.slice(0, 2)], arrows: [] },
    { text: `Nếu đi ${moveToVietnamese(game.board, move)} thì đối phương còn cách nào chống đỡ?`, squares: [move.slice(0, 2), move.slice(2, 4)], arrows: [move] },
  ];
}
