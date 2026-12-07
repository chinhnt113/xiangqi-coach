// One puzzle on the board: the player plays the solution moves, the app plays the replies. A wrong move stays on the board with the reason it fails and the refuting reply as an arrow until the player takes it back. Hints come one at a time (puzzle-hints.ts). The try is saved as soon as its rating outcome is known and again when the line is finished (puzzle-run.ts explains the scoring).

import { createGame, playMove, undo, type Game } from '../../src/game/game-record.js';
import type { Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import { createBoardView } from '../board/board-view.js';
import { checkSquare } from '../board/game-helpers.js';
import { engineStatus, whenEngineReady } from '../engine/engine-service.js';
import { routeHash } from '../router.js';
import { savePuzzleAttempt } from '../storage/database.js';
import type { PuzzleAttempt } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';
import { errorText } from '../ui/error-text.js';
import { SIDE_LABEL, signedDelta } from '../ui/vietnamese-labels.js';
import { DIFFICULTY_LABEL, playerMoveCount, puzzleHints, puzzleTask, THEME_LABEL } from './puzzle-hints.js';
import { attemptOutcome, checkPuzzleMove, wrongMoveFeedback, type WrongMoveFeedback } from './puzzle-run.js';

/** Depth of the engine check that finds the reply refuting a wrong move; a few tens of ms on a phone. */
const REFUTATION_DEPTH = 10;
const REPLY_DELAY_MS = 450;

export interface PuzzleRun {
  readonly puzzle: Puzzle;
  game: Game;
  /** Index into puzzle.solution of the player's next move. */
  step: number;
  phase: 'player' | 'reply' | 'wrong' | 'solved';
  wrongMoves: number;
  hintsUsed: number;
  /** Hints shown for the current step. */
  hintLevel: number;
  feedback: WrongMoveFeedback | null;
  attempt: PuzzleAttempt | null;
  saveError: string | null;
}

let current: PuzzleRun | null = null;

/** The puzzle on screen, for the headless check. */
export function activePuzzleRun(): PuzzleRun | null {
  return current;
}

function attribution(puzzle: Puzzle): HTMLElement {
  const { source } = puzzle;
  if (source.kind === 'online' && source.name && source.url && source.license) {
    return h('p', { class: 'muted small', 'data-testid': 'attribution' }, 'Nguồn: ', h('a', { href: source.url, target: '_blank', rel: 'noopener' }, source.name), `. Giấy phép: ${source.license}.`);
  }
  return h('p', { class: 'muted small' }, source.kind === 'composed' ? 'Thế cờ soạn riêng cho ứng dụng.' : 'Thế cờ lấy từ ván máy tự chơi.', ' Lời giải đã được máy kiểm tra.');
}

/** Renders the solver into `root`; `next` is the link target after a solve. Once `signal` aborts (the player left), the solver starts no new save, timer or search; a save already started completes. Returns the cleanup. */
export function renderPuzzleSolver(root: HTMLElement, puzzle: Puzzle, next: { href: string; label: string } | null, signal: AbortSignal): () => void {
  const run: PuzzleRun = { puzzle, game: createGame(puzzle.fen), step: 0, phase: 'player', wrongMoves: 0, hintsUsed: 0, hintLevel: 0, feedback: null, attempt: null, saveError: null };
  current = run;
  const alive = (): boolean => !signal.aborted;
  const attemptId = `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0]?.toString(36) ?? '0'}`;
  const started = new Date().toISOString();
  const side = run.game.sideToMove;
  let saving: Promise<unknown> = Promise.resolve();
  let decided = false;

  const save = (): void => {
    if (!alive()) return;
    decided = true;
    const attempt: PuzzleAttempt = {
      id: attemptId,
      puzzleId: puzzle.id,
      date: started,
      outcome: attemptOutcome(run.wrongMoves, run.hintsUsed),
      completed: run.phase === 'solved',
      wrongMoves: run.wrongMoves,
      hintsUsed: run.hintsUsed,
    };
    saving = saving
      .then(() => savePuzzleAttempt(attempt, puzzle.rating))
      .then(
        (stored) => {
          run.attempt = stored;
          run.saveError = null;
        },
        (error: unknown) => {
          run.saveError = errorText(error, 'Không lưu được kết quả bài này.');
        },
      )
      .then(() => alive() && update());
  };

  const board = createBoardView();
  board.setFlipped(side === 'black');
  const status = h('p', { class: 'status', 'aria-live': 'polite', 'data-testid': 'puzzle-status' });
  const panel = h('section', { class: 'card coach', 'aria-live': 'polite', 'data-testid': 'puzzle-panel' });
  // The task sits above the board for the whole puzzle, so the goal and the move count are seen first on a phone too, where the side column falls below the board.
  const task = h('p', { class: 'puzzle-task', 'data-testid': 'puzzle-task' }, puzzleTask(puzzle, side));
  const total = playerMoveCount(puzzle);
  const info = h('p', { class: 'game-info' }, `Bạn cầm ${SIDE_LABEL[side]} · ${DIFFICULTY_LABEL[puzzle.difficulty]} · khoảng ${puzzle.rating} điểm`);
  root.append(
    h('div', { class: 'play-layout' }, h('div', { class: 'board-column' }, info, task, board.element, status), h('div', { class: 'side-column' }, panel, attribution(puzzle), h('a', { class: 'button', href: routeHash('puzzles') }, 'Về danh sách bài tập'))),
  );

  /** Hints shown for the move due; only meaningful while `run.game` is the position before that move. */
  const hints = (): ReturnType<typeof puzzleHints> => (run.phase === 'player' ? puzzleHints(puzzle, run.game, run.step).slice(0, run.hintLevel) : []);

  const showHint = (): void => {
    if (run.phase !== 'player' || run.hintLevel >= 3) return;
    run.hintLevel += 1;
    run.hintsUsed += 1;
    if (!decided) save();
    update();
  };

  const retry = (): void => {
    if (run.phase !== 'wrong') return;
    run.game = undo(run.game, 1);
    run.phase = 'player';
    run.feedback = null;
    update();
  };

  const refute = async (after: Game, move: string): Promise<void> => {
    if (engineStatus().state !== 'ready' || !alive()) return;
    try {
      const { engine } = await whenEngineReady();
      const line = (await engine.analyse(after.fen, { depth: REFUTATION_DEPTH, multipv: 1 })).lines[0];
      if (!alive() || run.game !== after || !line?.move) return;
      run.feedback = wrongMoveFeedback(puzzle, after, move, { move: line.move, mate: line.mate });
      update();
    } catch (error) {
      console.warn('Refutation search failed', error);
    }
  };

  const onMove = (uci: string): void => {
    if (run.phase !== 'player' || !alive()) return;
    const check = checkPuzzleMove(puzzle, run.game, run.step, uci);
    run.game = playMove(run.game, uci);
    if (check.kind === 'wrong') {
      run.wrongMoves += 1;
      run.phase = 'wrong';
      run.feedback = wrongMoveFeedback(puzzle, run.game, uci, null);
      if (!decided) save();
      update();
      void refute(run.game, uci);
      return;
    }
    run.hintLevel = 0;
    if (check.reply === null) {
      run.phase = 'solved';
      save();
      update();
      return;
    }
    run.phase = 'reply';
    update();
    const reply = check.reply;
    setTimeout(() => {
      if (!alive() || run.phase !== 'reply') return;
      run.game = playMove(run.game, reply);
      run.step += 2;
      run.phase = 'player';
      update();
    }, REPLY_DELAY_MS);
  };

  const update = (): void => {
    const shown = hints();
    const lastHint = shown[shown.length - 1];
    board.setPosition(run.game.fen);
    board.setLastMove(run.game.plies[run.game.plies.length - 1]?.move ?? null);
    board.setCheck(checkSquare(run.game));
    board.setHighlights(run.phase === 'player' ? (lastHint?.squares ?? []) : []);
    board.setArrows(run.phase === 'wrong' ? (run.feedback?.arrows ?? []) : run.phase === 'player' ? (lastHint?.arrows ?? []) : []);
    board.setInteractive(run.phase === 'player' ? { legalMoves: run.game.legalMoves, onMove } : null);
    status.textContent = { player: `Đến lượt bạn: nước ${run.step / 2 + 1}/${total}.`, reply: 'Đối phương đang đi…', wrong: 'Chưa đúng.', solved: 'Bạn đã giải xong!' }[run.phase];

    const parts: (HTMLElement | null)[] = [];
    if (run.phase === 'wrong' && run.feedback) {
      parts.push(h('p', { class: 'coach-question', 'data-testid': 'puzzle-wrong' }, run.feedback.text), h('button', { class: 'button primary', 'data-action': 'retry', onclick: retry }, 'Đi lại'));
    }
    if (run.phase === 'solved') {
      const change = run.attempt?.ratingChange;
      parts.push(
        h('h2', { 'data-testid': 'puzzle-solved' }, run.wrongMoves || run.hintsUsed ? 'Đã giải xong, có trợ giúp.' : 'Chính xác! Bạn tự giải được.'),
        h('p', {}, `Chủ đề: ${puzzle.themes.map((t) => THEME_LABEL[t] ?? t).join(', ')}.`),
        run.attempt ? h('p', { 'data-testid': 'puzzle-rating' }, change ? `Điểm: ${Math.round(change.before)} → ${Math.round(change.after)} (${signedDelta(change.after - change.before)})` : 'Lần thử lại không tính điểm.') : h('p', { class: 'muted' }, 'Đang lưu…'),
        h('div', { class: 'actions' }, next ? h('a', { class: 'button primary', href: next.href, 'data-action': 'next-puzzle' }, next.label) : null),
      );
    }
    if (shown.length && run.phase === 'player') parts.push(h('ul', { class: 'notes', 'data-testid': 'puzzle-hints' }, ...shown.map((hint) => h('li', { class: 'note' }, hint.text))));
    if (run.phase === 'player' && run.hintLevel < 3) parts.push(h('div', { class: 'actions' }, h('button', { class: 'button small', 'data-action': 'hint', onclick: showHint }, `Gợi ý (${run.hintLevel + 1}/3)`)));
    if (run.phase === 'player' && !decided) parts.push(h('p', { class: 'muted small' }, 'Tự giải không cần gợi ý và không đi sai thì lần thử đầu được cộng điểm.'));
    if (run.saveError) parts.push(h('p', { class: 'error' }, run.saveError));
    panel.replaceChildren(...parts.filter((p): p is HTMLElement => p !== null));
  };
  update();

  return () => {
    if (current === run) current = null;
  };
}
