// Review of one stored game: grades and notes for the player's moves, stepped through on the board, and the habit summary.
//
// The review is computed once and kept with the game. To show progress, the page reviews the player's moves one by one, which fills the engine's search cache, then reviewGame builds the GameReview from cached searches.

import { explainGameReview, explainMoveReview, GRADE_VI, reviewGame, reviewMove, type CoachNote, type GameMoveReview, type GameReview, type MoveGrade } from '../../src/coach/index.js';
import { createGame, playMove, type Game } from '../../src/game/game-record.js';
import { createBoardView } from '../board/board-view.js';
import { checkSquare, moveListOf } from '../board/game-helpers.js';
import type { Analysis } from '../engine/engine-service.js';
import { timings } from '../engine/timings.js';
import { LEARN_SEARCH } from '../play/learn-coach.js';
import { routeHash, type Page } from '../router.js';
import { loadGame, saveGameReview } from '../storage/database.js';
import type { StoredGame } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';
import { requireEngine } from '../ui/engine-gate.js';
import { formatDate, MODE_LABEL, resultSentence, SIDE_LABEL } from '../ui/vietnamese-labels.js';

const GRADE_CLASS: Record<MoveGrade, string> = { best: 'best', good: 'good', inaccuracy: 'inaccuracy', mistake: 'mistake', blunder: 'blunder' };
const GRADE_SHORT: Record<MoveGrade, string> = { best: '!!', good: '!', inaccuracy: '?!', mistake: '?', blunder: '??' };

function replay(game: StoredGame): Game[] {
  const games = [createGame(game.startFen)];
  for (const move of game.moves) {
    const last = games[games.length - 1];
    if (!last) break;
    games.push(playMove(last, move));
  }
  return games;
}

async function computeReview(game: StoredGame, { oracle, engine }: Analysis, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<GameReview> {
  const started = performance.now();
  const positions = replay(game);
  const own = game.moves.flatMap((move, index) => (positions[index]?.sideToMove === game.side ? [{ fen: positions[index]?.fen ?? '', move }] : []));
  onProgress(0, own.length);
  for (const [index, { fen, move }] of own.entries()) {
    if (signal.aborted) throw new DOMException('Page left', 'AbortError');
    await reviewMove(fen, move, { oracle, engine, ...LEARN_SEARCH });
    onProgress(index + 1, own.length);
  }
  const review = await reviewGame(game.moves, { oracle, engine, side: game.side, ...(game.startFen ? { fen: game.startFen } : {}), ...LEARN_SEARCH });
  timings.gameReviews.push({ moves: own.length, ms: Math.round(performance.now() - started) });
  return review;
}

function notesList(notes: readonly CoachNote[], onPick: (note: CoachNote) => void, testId?: string): HTMLElement {
  return h(
    'ul',
    { class: 'notes', ...(testId ? { 'data-testid': testId } : {}) },
    ...notes.map((n) => h('li', {}, h('button', { class: `note note-${n.topic}`, type: 'button', onclick: () => onPick(n) }, n.text))),
  );
}

function renderReview(root: HTMLElement, stored: StoredGame, review: GameReview): () => void {
  const positions = replay(stored);
  const texts = moveListOf(positions[positions.length - 1] ?? createGame());
  const byPly = new Map<number, GameMoveReview>(review.reviews.map((r) => [r.ply, r]));
  let ply = 0;

  const board = createBoardView();
  board.setFlipped(stored.side === 'black');
  const moveText = h('p', { class: 'review-move', 'aria-live': 'polite' });
  const moveNotes = h('div', { class: 'review-notes' });
  const list = h('ol', { class: 'review-list' });
  const counter = h('span', { class: 'muted small' });

  const button = (label: string, aria: string, action: string, onClick: () => void): HTMLButtonElement =>
    h('button', { class: 'button icon', type: 'button', 'aria-label': aria, 'data-action': action, onclick: onClick }, label);
  const nav = h(
    'div',
    { class: 'actions review-nav' },
    button('⏮', 'Về đầu ván', 'first', () => go(0)),
    button('◀', 'Nước trước', 'prev', () => go(ply - 1)),
    counter,
    button('▶', 'Nước sau', 'next', () => go(ply + 1)),
    button('⏭', 'Về cuối ván', 'last', () => go(stored.moves.length)),
  );

  const items = texts.map((text, index) => {
    const r = byPly.get(index + 1);
    const item = h(
      'button',
      { class: `review-ply${r ? ` grade-${GRADE_CLASS[r.grade]}` : ''}`, type: 'button', onclick: () => go(index + 1) },
      h('span', { class: 'ply-number' }, index % 2 === 0 ? `${Math.floor(index / 2) + 1}.` : ''),
      h('span', {}, text),
      r ? h('span', { class: 'badge', title: GRADE_VI[r.grade] }, GRADE_SHORT[r.grade]) : null,
    );
    list.append(h('li', {}, item));
    return item;
  });

  const go = (target: number): void => {
    ply = Math.max(0, Math.min(stored.moves.length, target));
    const game = positions[ply] ?? createGame();
    board.setPosition(game.fen);
    board.setLastMove(game.plies[game.plies.length - 1]?.move ?? null);
    board.setCheck(checkSquare(game));
    counter.textContent = `${ply} / ${stored.moves.length}`;
    items.forEach((item, index) => item.classList.toggle('current', index + 1 === ply));
    // Scroll only the move list; scrollIntoView would also scroll the page away from the board on a phone.
    const item = items[ply - 1]?.parentElement;
    if (item) list.scrollTop = item.offsetTop - list.clientHeight / 2;

    const r = byPly.get(ply);
    if (ply === 0) {
      moveText.textContent = 'Thế cờ ban đầu.';
      moveNotes.replaceChildren();
      board.setHighlights([]);
    } else if (r) {
      const notes = explainMoveReview(r);
      moveText.textContent = `Nước của bạn: ${texts[ply - 1] ?? ''} · ${GRADE_VI[r.grade]}`;
      moveNotes.replaceChildren(notesList(notes, (n) => board.setHighlights(n.squares), 'move-notes'));
      board.setHighlights(notes[1]?.squares ?? notes[0]?.squares ?? []);
    } else {
      moveText.textContent = `Nước của máy: ${texts[ply - 1] ?? ''}`;
      moveNotes.replaceChildren();
      board.setHighlights([]);
    }
  };

  const summary = explainGameReview(review);
  root.append(
    h(
      'section',
      { class: 'card' },
      h('h1', {}, 'Xem lại ván'),
      h('p', { class: 'muted small' }, `${formatDate(stored.date)} · Bạn cầm ${SIDE_LABEL[stored.side]} · Cấp ${stored.level} · ${MODE_LABEL[stored.mode]}`),
      h('p', {}, resultSentence(stored.result, stored.reason, stored.side)),
    ),
    h(
      'div',
      { class: 'play-layout' },
      h('div', { class: 'board-column' }, board.element, nav),
      h(
        'div',
        { class: 'side-column' },
        h('section', { class: 'card' }, moveText, moveNotes),
        h('section', { class: 'card' }, h('h2', {}, 'Tổng kết'), notesList(summary, () => undefined, 'summary-notes')),
        h('section', { class: 'card moves' }, h('h2', {}, 'Các nước'), list),
      ),
    ),
  );

  const onKey = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'ArrowLeft') go(ply - 1);
    else if (event.key === 'ArrowRight') go(ply + 1);
  };
  document.addEventListener('keydown', onKey);
  // Start at the first move the review stopped on, if any; otherwise at the start.
  const firstMistake = review.reviews.find((r) => r.grade === 'mistake' || r.grade === 'blunder');
  go(firstMistake?.ply ?? 0);
  return () => document.removeEventListener('keydown', onKey);
}

export const reviewPage: Page = {
  route: 'review',
  title: 'Xem lại ván',
  navParent: 'progress',
  async render(root, { params, signal }) {
    const id = params[0];
    const stored = id ? await loadGame(id) : undefined;
    if (!stored) {
      root.append(h('section', { class: 'card' }, h('p', {}, 'Không tìm thấy ván cờ này.'), h('a', { class: 'button', href: routeHash('history') }, 'Về Lịch sử')));
      return;
    }
    let review = stored.review;
    if (!review) {
      const analysis = await requireEngine(root, signal);
      const text = h('p', { 'aria-live': 'polite' }, 'Thầy đang xem lại ván…');
      const bar = h('progress', { class: 'loading-bar', max: 1, value: 0 });
      const card = h('section', { class: 'card loading-card', 'data-testid': 'review-progress' }, h('h2', {}, 'Đang xem lại ván'), text, bar);
      root.append(card);
      review = await computeReview(
        stored,
        analysis,
        (done, total) => {
          text.textContent = `Thầy đang xem lại ván: ${done} / ${total} nước của bạn`;
          bar.value = total ? done / total : 1;
        },
        signal,
      );
      card.remove();
      await saveGameReview(stored.id, review).catch((error: unknown) => console.warn('Saving the review failed', error));
    }
    if (signal.aborted) return;
    return renderReview(root, stored, review);
  },
};
