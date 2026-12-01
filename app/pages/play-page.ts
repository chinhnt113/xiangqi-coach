// Play: choose side, bot level and mode, then play on the shared board. Game logic lives in play/play-session.ts; this module only renders it.

import { parseFen } from '../../src/board/parse-fen.js';
import type { Side } from '../../src/board/board-types.js';
import { BOT_LEVELS, type BotLevelId } from '../../src/bot/bot-levels.js';
import type { CoachNote } from '../../src/coach/index.js';
import type { Game } from '../../src/game/game-record.js';
import { suggestBotLevel } from '../../src/rating/glicko2.js';
import { createBoardView } from '../board/board-view.js';
import { checkSquare, moveListOf } from '../board/game-helpers.js';
import type { Analysis } from '../engine/engine-service.js';
import {
  abandonSession,
  activeSession,
  highlightSquares,
  keepMove,
  onSessionChange,
  playerMove,
  ratedGameAtStake,
  resignGame,
  retryAfterError,
  revealThreat,
  showReasons,
  startSession,
  takeBack,
  type Session,
} from '../play/play-session.js';
import { routeHash, setLeaveGuard, type Page } from '../router.js';
import { loadRating, loadSettings, saveSettings } from '../storage/database.js';
import type { GameMode } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';
import { requireEngine } from '../ui/engine-gate.js';
import { errorText } from '../ui/error-text.js';
import { MODE_LABEL, SIDE_LABEL, signedDelta } from '../ui/vietnamese-labels.js';

const RATED_LEAVE_TEXT = 'Ván Thi đấu chưa kết thúc. Bỏ ván bây giờ sẽ tính là bạn thua (như đầu hàng) và điểm bị trừ. Bạn có chắc?';

/** Ply texts as rows "1. Pháo 2 bình 5 · Mã 8 tiến 7", numbered by full move. */
function moveRows(game: Game): HTMLElement {
  const texts = moveListOf(game);
  const list = h('ol', { class: 'move-list', 'aria-label': 'Các nước đã đi' });
  const blackFirst = parseFen(game.startFen).sideToMove === 'black';
  const cells = blackFirst ? ['…', ...texts] : texts;
  for (let i = 0; i < cells.length; i += 2) {
    list.append(h('li', {}, h('span', { class: 'move' }, cells[i] ?? ''), h('span', { class: 'move' }, cells[i + 1] ?? '')));
  }
  return list;
}

function segmented<T extends string>(name: string, legend: string, options: readonly { value: T; label: string }[], selected: T): HTMLFieldSetElement {
  return h(
    'fieldset',
    { class: 'segmented' },
    h('legend', {}, legend),
    ...options.map((option) =>
      h('label', {}, h('input', { type: 'radio', name, value: option.value, checked: option.value === selected }), h('span', {}, option.label)),
    ),
  );
}

async function renderSetup(root: HTMLElement, analysis: Analysis, rerender: () => void, signal: AbortSignal): Promise<void> {
  const [rating, settings] = await Promise.all([loadRating(), loadSettings()]);
  if (signal.aborted) return;
  const suggested = suggestBotLevel(rating.rating);
  const levelSelect = h(
    'select',
    { name: 'level', id: 'level' },
    ...BOT_LEVELS.map((level) =>
      h('option', { value: level.id, selected: level.id === suggested.id }, `Cấp ${level.id}: ${level.name} (~${level.rating})${level.id === suggested.id ? ' · gợi ý' : ''}`),
    ),
  );
  const threats = h('input', { type: 'checkbox', name: 'threats', checked: settings.threatWarnings });
  const form = h(
    'form',
    { class: 'card setup' },
    h('h1', {}, 'Ván mới'),
    segmented<Side>('side', 'Bạn cầm quân', [
      { value: 'red', label: 'Đỏ (đi trước)' },
      { value: 'black', label: 'Đen' },
    ], 'red'),
    h('label', { class: 'field', for: 'level' }, h('span', {}, 'Cấp máy'), levelSelect),
    segmented<GameMode>('mode', 'Chế độ', [
      { value: 'learn', label: 'Học' },
      { value: 'rated', label: 'Thi đấu' },
    ], 'learn'),
    h('p', { class: 'muted small' }, 'Học: thầy dừng lại khi bạn đi sai và hỏi bạn. Thi đấu: thầy im lặng, ván cờ tính điểm.'),
    h('label', { class: 'check' }, threats, h('span', {}, 'Nhắc khi đối phương đang dọa ăn quân (chế độ Học)')),
    h('button', { class: 'button primary block', type: 'submit', 'data-action': 'start' }, 'Bắt đầu'),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const threatWarnings = threats.checked;
    if (threatWarnings !== settings.threatWarnings) void saveSettings({ ...settings, threatWarnings }).catch((error: unknown) => console.error('Saving the settings failed', error));
    startSession(
      {
        side: data.get('side') === 'black' ? 'black' : 'red',
        level: Number(data.get('level')) as BotLevelId, // the select only offers BOT_LEVELS ids
        mode: data.get('mode') === 'rated' ? 'rated' : 'learn',
        threatWarnings,
      },
      analysis,
    );
    rerender();
  });
  root.append(form);
}

function noteList(notes: readonly CoachNote[]): HTMLElement {
  return h(
    'ul',
    { class: 'notes' },
    ...notes.map((n) =>
      h('li', {}, h('button', { class: 'note', type: 'button', onclick: () => highlightSquares(n.squares), 'aria-label': `${n.text} (bấm để tô quân liên quan)` }, n.text)),
    ),
  );
}

const STATUS_TEXT: Record<Session['phase'], string> = {
  player: 'Đến lượt bạn.',
  reviewing: 'Thầy đang xem nước của bạn…',
  stopped: 'Thầy muốn bạn nghĩ lại.',
  bot: 'Máy đang nghĩ…',
  over: 'Ván cờ đã kết thúc.',
  error: 'Có lỗi.',
};

function coachPanel(session: Session): HTMLElement | null {
  if (session.phase === 'error' && session.error) {
    return h('section', { class: 'card coach coach-stop' }, h('p', {}, session.error.message), h('button', { class: 'button', onclick: retryAfterError }, 'Thử lại'));
  }
  const fb = session.feedback;
  if (session.phase === 'stopped' && fb?.kind === 'stop') {
    return h(
      'section',
      { class: 'card coach coach-stop', 'aria-live': 'polite', 'data-testid': 'coach-stop' },
      h('p', { class: `grade-tag grade-stop` }, fb.grade),
      h('p', { class: 'coach-question' }, fb.question),
      session.showReasons ? noteList(fb.reasons) : null,
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'button primary', onclick: takeBack, 'data-action': 'take-back' }, 'Đi lại'),
        h('button', { class: 'button', onclick: keepMove, 'data-action': 'keep' }, 'Giữ nước'),
        session.showReasons ? null : h('button', { class: 'button', onclick: showReasons, 'data-action': 'reasons' }, 'Xem lý do'),
      ),
    );
  }
  const parts: HTMLElement[] = [];
  if (session.phase === 'reviewing') parts.push(h('p', { class: 'coach-quiet' }, 'Thầy đang xem…'));
  else if (fb?.kind === 'quiet') parts.push(h('p', { class: 'coach-quiet', 'data-testid': 'coach-quiet' }, fb.text));
  if (session.threat && session.phase === 'player') {
    parts.push(
      h(
        'div',
        { class: 'coach-threat', 'data-testid': 'coach-threat' },
        h('p', { class: 'coach-question' }, `Khoan đã: ${session.threat.question}`),
        session.threatRevealed ? noteList(session.threat.notes) : h('button', { class: 'button small', onclick: revealThreat, 'data-action': 'reveal-threat' }, 'Chỉ cho tôi'),
      ),
    );
  }
  return parts.length ? h('section', { class: 'card coach', 'aria-live': 'polite' }, ...parts) : null;
}

function endPanel(session: Session, onNewGame: () => void): HTMLElement | null {
  const end = session.end;
  if (session.phase !== 'over' || !end) return null;
  const rating = end.rating;
  return h(
    'section',
    { class: 'card end', 'data-testid': 'game-end', 'aria-live': 'polite' },
    h('h2', {}, end.sentence),
    rating
      ? h('p', { 'data-testid': 'rating-change' }, `Điểm: ${Math.round(rating.before)} → ${Math.round(rating.after)} (${signedDelta(rating.after - rating.before)})`)
      : session.mode === 'learn'
        ? h('p', { class: 'muted' }, 'Ván Học không tính điểm.')
        : null,
    h(
      'div',
      { class: 'actions' },
      end.saved ? h('a', { class: 'button primary', href: routeHash('review', session.id), 'data-action': 'review' }, 'Xem lại ván') : h('span', { class: 'muted' }, 'Đang lưu…'),
      h('button', { class: 'button', onclick: onNewGame, 'data-action': 'new-game' }, 'Ván mới'),
    ),
  );
}

function renderGame(root: HTMLElement, session: Session, rerender: () => void): () => void {
  const board = createBoardView();
  board.setFlipped(session.side === 'black');
  const info = h('p', { class: 'game-info' }, `Bạn cầm ${SIDE_LABEL[session.side]} · Cấp ${session.level.id} ${session.level.name} · ${MODE_LABEL[session.mode]}`);
  const status = h('p', { class: 'status', 'aria-live': 'polite', 'data-testid': 'status' });
  const panels = h('div', { class: 'panels' });
  const moves = h('div', { class: 'moves card' });
  const newGame = (): void => {
    if (ratedGameAtStake(session)) {
      if (!confirm(RATED_LEAVE_TEXT)) return;
      // The resignation is saved first; on a save error the session stays and shows "Thử lại".
      void resignGame().then(() => {
        if (activeSession() !== session || !session.end?.saved) return;
        abandonSession();
        rerender();
      });
      return;
    }
    if (session.phase !== 'over' && session.game.plies.length > 0 && !confirm('Bỏ ván đang chơi và bắt đầu ván mới?')) return;
    abandonSession();
    rerender();
  };
  const resignButton = h('button', { class: 'button', 'data-action': 'resign', onclick: () => confirm('Bạn chắc muốn đầu hàng?') && resignGame() }, 'Đầu hàng');
  const controls = h(
    'div',
    { class: 'actions' },
    resignButton,
    h('button', { class: 'button', 'data-action': 'new-game', onclick: newGame }, 'Ván mới'),
  );
  root.append(h('div', { class: 'play-layout' }, h('div', { class: 'board-column' }, info, board.element, status), h('div', { class: 'side-column' }, panels, controls, moves)));

  const update = (): void => {
    const game = session.game;
    board.setPosition(game.fen);
    board.setLastMove(game.plies[game.plies.length - 1]?.move ?? null);
    board.setCheck(checkSquare(game));
    board.setHighlights(session.highlights);
    board.setInteractive(session.phase === 'player' ? { legalMoves: game.legalMoves, onMove: playerMove } : null);
    status.textContent = game.inCheck && session.phase === 'player' ? 'Bạn đang bị chiếu!' : STATUS_TEXT[session.phase];
    controls.hidden = session.phase === 'over';
    // A coach stop on a move that already ended the game: "Giữ nước" accepts the result and "Đi lại" takes it back, so resigning has no meaning there.
    resignButton.hidden = game.status.result !== 'ongoing';
    panels.replaceChildren(...[coachPanel(session), endPanel(session, newGame)].filter((p): p is HTMLElement => p !== null));
    moves.replaceChildren(h('h2', {}, 'Nước đi'), game.plies.length ? moveRows(game) : h('p', { class: 'muted small' }, 'Chưa có nước nào.'));
  };
  update();
  return onSessionChange(() => {
    if (activeSession() === session) update();
  });
}

export const playPage: Page = {
  route: 'play',
  title: 'Chơi',
  nav: { label: 'Chơi', icon: '♟', order: 10 },
  async render(root, { signal }) {
    const analysis = await requireEngine(root, signal);
    let cleanup: (() => void) | null = null;
    // Work that finishes after the player left (a resignation saved on "Ván mới") must not draw the Play page again.
    const rerender = (): void => {
      if (signal.aborted) return;
      cleanup?.();
      cleanup = null;
      root.replaceChildren();
      const session = activeSession();
      if (session) cleanup = renderGame(root, session, rerender);
      else void renderSetup(root, analysis, rerender, signal).catch((error: unknown) => root.append(h('p', { class: 'error' }, errorText(error, 'Không mở được phần chọn ván mới. Hãy tải lại trang.'))));
    };
    rerender();
    // Leaving the page during a Rated game counts as a resignation once the player confirms; the next page opens after the game is saved.
    const unguard = setLeaveGuard(() => {
      const session = activeSession();
      if (!session || !ratedGameAtStake(session)) return true;
      if (!confirm(RATED_LEAVE_TEXT)) return false;
      return resignGame().then(() => true);
    });
    return () => {
      unguard();
      cleanup?.();
    };
  },
};
