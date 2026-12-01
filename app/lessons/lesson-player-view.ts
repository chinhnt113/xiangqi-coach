// Plays one lesson: text screens (with a board when the step has a position), steps where the player finds the move on the board, then the quiz. Progress is saved on every screen change, so the lesson resumes where the player left it.

import type { Lesson } from '../../scripts/lessons/lesson-schema.js';
import { moveToVietnamese } from '../../src/coach/index.js';
import { createGame, playMoves, type Game } from '../../src/game/game-record.js';
import { createBoardView } from '../board/board-view.js';
import { checkSquare } from '../board/game-helpers.js';
import { routeHash } from '../router.js';
import { saveLessonProgress } from '../storage/database.js';
import { errorText } from '../ui/error-text.js';
import type { LessonProgress } from '../storage/storage-schema.js';
import { append, h } from '../ui/dom.js';
import { lessonItems, matchLessonMove, type LessonItem } from './lesson-steps.js';

/** Wrong tries on one screen before "Xem đáp án" appears. */
const TRIES_BEFORE_ANSWER = 2;

interface Screen {
  game: Game;
  phase: 'ask' | 'wrong' | 'correct';
  message: string;
  tries: number;
  hint: boolean;
  answer: boolean;
}

export function renderLessonPlayer(root: HTMLElement, lesson: Lesson, saved: LessonProgress | undefined, next: Lesson | null): void {
  const items = lessonItems(lesson);
  let index = saved && !saved.done ? Math.min(saved.step, items.length - 1) : 0;
  let quizCorrect = saved && !saved.done ? saved.quizCorrect : 0;
  let done = saved?.done ?? false;
  let screen: Screen | null = null;
  let screenIndex = -1;
  const errorLine = h('p', { class: 'error', hidden: true });

  const persist = (): void => {
    const progress: LessonProgress = { lessonId: lesson.id, step: index, done, quizCorrect, updatedAt: new Date().toISOString() };
    saveLessonProgress(progress).then(
      () => (errorLine.hidden = true),
      (error: unknown) => {
        errorLine.hidden = false;
        errorLine.textContent = errorText(error, 'Không lưu được tiến độ bài học.');
      },
    );
  };

  const board = createBoardView();
  const counter = h('p', { class: 'game-info' });
  const bar = h('progress', { class: 'loading-bar', max: items.length });
  const body = h('section', { class: 'card coach', 'aria-live': 'polite', 'data-testid': 'lesson-panel' });
  const boardColumn = h('div', { class: 'board-column' }, counter, bar, board.element);
  root.append(h('h1', {}, lesson.title), h('div', { class: 'play-layout' }, boardColumn, h('div', { class: 'side-column' }, body, errorLine)));

  const go = (to: number): void => {
    index = to;
    if (to === 0) quizCorrect = 0;
    if (index >= items.length) done = true;
    persist();
    show();
  };
  const nextButton = (label = 'Tiếp'): HTMLElement => h('button', { class: 'button primary', 'data-action': 'lesson-next', onclick: () => go(index + 1) }, label);

  const finish = (): void => {
    boardColumn.hidden = true;
    body.replaceChildren(
      h('h2', { 'data-testid': 'lesson-done' }, 'Hoàn thành bài học!'),
      h('p', {}, `Câu kiểm tra trả lời đúng ngay lần đầu: ${quizCorrect}/${lesson.quiz.length}.`),
      h(
        'div',
        { class: 'actions' },
        next ? h('a', { class: 'button primary', href: routeHash('lessons', next.id) }, `Bài tiếp: ${next.title}`) : null,
        h('a', { class: 'button', href: routeHash('lessons') }, 'Danh sách bài học'),
        h('button', { class: 'button', onclick: () => go(0) }, 'Học lại'),
      ),
    );
  };

  const moveScreen = (item: Extract<LessonItem, { kind: 'move' | 'quiz' }>): void => {
    const data = item.kind === 'move' ? item.step : item.item;
    const reply = item.kind === 'move' ? item.step.reply : undefined;
    const start = createGame(data.fen);
    const state = screen ?? { game: start, phase: 'ask', message: '', tries: 0, hint: false, answer: false };
    screen = state;
    const answer = data.accept[0] ?? '';
    const reveal = (field: 'hint' | 'answer'): void => {
      state[field] = true;
      show();
    };
    board.setFlipped(start.sideToMove === 'black');
    board.setPosition(state.game.fen);
    board.setLastMove(state.game.plies[state.game.plies.length - 1]?.move ?? null);
    board.setCheck(checkSquare(state.game));
    board.setHighlights(state.answer && state.phase !== 'correct' ? [answer.slice(0, 2), answer.slice(2, 4)] : []);
    board.setArrows(state.answer && state.phase !== 'correct' ? [answer] : []);
    board.setInteractive(
      state.phase === 'correct'
        ? null
        : {
            legalMoves: state.game.legalMoves,
            onMove: (uci) => {
              const match = matchLessonMove(data.accept, reply, uci);
              if (match.kind === 'wrong') {
                state.tries += 1;
                state.phase = 'wrong';
                state.message = item.kind === 'move' ? item.step.wrong : 'Chưa đúng, thử lại nhé.';
              } else {
                if (item.kind === 'quiz' && state.tries === 0 && !state.hint && !state.answer) quizCorrect += 1;
                state.game = playMoves(start, match.line);
                state.phase = 'correct';
                const scripted = match.scripted ? ` Bài học đi tiếp với nước ${moveToVietnamese(start.board, answer)}.` : '';
                state.message = item.kind === 'move' ? `${item.step.correct}${scripted}` : `Đúng! ${item.item.explanation}`;
              }
              show();
            },
          },
    );
    const tone = state.phase === 'wrong' ? 'coach-question' : state.phase === 'correct' ? 'lesson-correct' : '';
    body.replaceChildren();
    append(body, [
      item.kind === 'quiz' ? h('p', { class: 'grade-tag' }, `Kiểm tra ${item.number}/${item.total}`) : null,
      h('p', { class: 'coach-question' }, data.prompt),
      state.message ? h('p', { class: tone, 'data-testid': `lesson-${state.phase}` }, state.message) : null,
      state.hint && data.hint && state.phase !== 'correct' ? h('p', { class: 'note' }, data.hint) : null,
      state.answer && state.phase !== 'correct' ? h('p', { class: 'muted' }, `Đáp án: ${moveToVietnamese(start.board, answer)}. Hãy đi nước này.`) : null,
      h(
        'div',
        { class: 'actions' },
        state.phase === 'correct' ? nextButton() : null,
        state.phase !== 'correct' && data.hint && !state.hint ? h('button', { class: 'button small', 'data-action': 'lesson-hint', onclick: () => reveal('hint') }, 'Gợi ý') : null,
        state.phase !== 'correct' && state.tries >= TRIES_BEFORE_ANSWER && !state.answer ? h('button', { class: 'button small', onclick: () => reveal('answer') }, 'Xem đáp án') : null,
      ),
    ]);
  };

  const textScreen = (item: Extract<LessonItem, { kind: 'text' }>): void => {
    const { step } = item;
    boardColumn.hidden = !step.fen;
    if (step.fen) {
      board.setFlipped(false);
      board.setPosition(step.fen);
      board.setLastMove(null);
      board.setCheck(null);
      board.setHighlights(step.highlights ?? []);
      board.setArrows((step.arrows ?? []).map(([from, to]) => from + to));
      board.setInteractive(null);
    }
    body.replaceChildren(h('p', {}, step.text), h('div', { class: 'actions' }, nextButton()));
  };

  function show(): void {
    screen = screen && screenIndex === index ? screen : null;
    screenIndex = index;
    const item = items[index];
    if (!item) return finish();
    boardColumn.hidden = false;
    counter.textContent = `Bước ${index + 1}/${items.length}`;
    bar.value = index;
    if (item.kind === 'text') textScreen(item);
    else moveScreen(item);
  }
  persist();
  show();
}
