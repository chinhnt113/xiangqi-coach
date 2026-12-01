// One game against the bot: the turn loop, Learn-mode coaching, the end of the game, the rating update and saving.
//
// The session lives in module scope, so leaving the Play page and coming back resumes the game. The view subscribes with onSessionChange and renders from the session's fields. Every async step checks that its session is still the current one and that the game has not moved on, so a new game or a take-back never receives a stale engine answer.
//
// A Rated game is written to storage after each move once the player has moved, so a reload or a closed tab still counts it (rated-game-recovery.ts). At the end every game stores its habit counts for the Progress page: a Learn game from the reviews made during play, a Rated game from the game review run in the background after the result is saved.

import type { Side } from '../../src/board/board-types.js';
import { mulberry32 } from '../../src/board/rules-oracle.js';
import { botLevel, type BotLevel, type BotLevelId } from '../../src/bot/bot-levels.js';
import { playBotMove } from '../../src/bot/choose-bot-move.js';
import { buildCoachSheet, explainMoveReview, explainPosition, reviewMove, type MoveReview } from '../../src/coach/index.js';
import { createGame, playMove, resign, undo, type Game } from '../../src/game/game-record.js';
import type { Analysis } from '../engine/engine-service.js';
import { timings } from '../engine/timings.js';
import { habitCounts, storeGameHabits } from '../progress/game-habits.js';
import { saveFinishedGame, saveRatedGameInProgress } from '../storage/database.js';
import type { GameMode, StoredGame } from '../storage/storage-schema.js';
import { errorText } from '../ui/error-text.js';
import { resultSentence } from '../ui/vietnamese-labels.js';
import { LEARN_SEARCH, moveFeedback, threatWarning, type MoveFeedback, type ThreatWarning } from './learn-coach.js';
import { holdRatedGameLock, rateBotGame } from './rated-game-recovery.js';

export interface GameSetup {
  readonly side: Side;
  readonly level: BotLevelId;
  readonly mode: GameMode;
  readonly threatWarnings: boolean;
}

export type Phase = 'player' | 'reviewing' | 'stopped' | 'bot' | 'over' | 'error';

export interface GameEnd {
  readonly sentence: string;
  /** Rated games: rating before and after. */
  readonly rating?: { readonly before: number; readonly after: number };
  /** False until the game is in storage. */
  readonly saved: boolean;
}

export interface Session {
  readonly id: string;
  readonly side: Side;
  readonly level: BotLevel;
  readonly mode: GameMode;
  readonly threatWarnings: boolean;
  game: Game;
  phase: Phase;
  /** Feedback on the player's last move (Learn mode). */
  feedback: MoveFeedback | null;
  /** The player asked for the reasons of a stopped move. */
  showReasons: boolean;
  /** Threat question before the player's move (Learn mode). */
  threat: ThreatWarning | null;
  threatRevealed: boolean;
  /** Coach squares to highlight. */
  highlights: readonly string[];
  end: GameEnd | null;
  error: { readonly message: string; readonly retry: () => void } | null;
}

let flow: SessionFlow | null = null;
const listeners = new Set<() => void>();

export function activeSession(): Session | null {
  return flow?.session ?? null;
}

export function onSessionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function changed(): void {
  for (const listener of listeners) listener();
}

function randomUint32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now();
}

/** Leaves the current game without saving it. */
export function abandonSession(): void {
  flow?.release();
  flow = null;
  changed();
}

/** The review of the last Rated game, running in the background until a new game starts. */
let backgroundReview: AbortController | null = null;

export function startSession(setup: GameSetup, analysis: Analysis): void {
  // The engine serves one search at a time: the new game must not wait behind the previous game's review.
  backgroundReview?.abort();
  backgroundReview = null;
  const session: Session = {
    id: `${Date.now().toString(36)}-${randomUint32().toString(36)}`,
    side: setup.side,
    level: botLevel(setup.level),
    mode: setup.mode,
    threatWarnings: setup.mode === 'learn' && setup.threatWarnings,
    game: createGame(),
    phase: 'player',
    feedback: null,
    showReasons: false,
    threat: null,
    threatRevealed: false,
    highlights: [],
    end: null,
    error: null,
  };
  flow = new SessionFlow(session, analysis, mulberry32(randomUint32()));
  flow.nextTurn();
}

/** The player's move, tapped on the board. */
export function playerMove(uci: string): void {
  void flow?.onPlayerMove(uci);
}

/** Learn mode, after a stopped move: take it back. */
export function takeBack(): void {
  flow?.takeBack();
}

/** Learn mode, after a stopped move: keep it; the bot replies. */
export function keepMove(): void {
  flow?.keep();
}

/** Learn mode, after a stopped move: show every reason and highlight their squares. */
export function showReasons(): void {
  const session = flow?.session;
  if (!session || session.feedback?.kind !== 'stop') return;
  session.showReasons = true;
  session.highlights = session.feedback.reasons.filter((n) => n.topic !== 'grade' && n.topic !== 'question').flatMap((n) => n.squares);
  changed();
}

export function revealThreat(): void {
  const session = flow?.session;
  if (!session?.threat) return;
  session.threatRevealed = true;
  session.highlights = session.threat.notes.flatMap((n) => n.squares);
  changed();
}

/** Highlights the squares of one note the player tapped. */
export function highlightSquares(squares: readonly string[]): void {
  if (!flow) return;
  flow.session.highlights = squares;
  changed();
}

/** Resigns for the player; resolves once the game is over and saved (or the save failed and the session shows the error). */
export function resignGame(): Promise<void> {
  return flow?.resign() ?? Promise.resolve();
}

/** True when leaving `session` now would cost rating: a Rated game still running in which the player has made a move. Leaving it counts as a resignation. */
export function ratedGameAtStake(session: Session): boolean {
  return session.mode === 'rated' && session.phase !== 'over' && session.game.status.result === 'ongoing' && session.game.plies.some((ply) => ply.side === session.side);
}

export function retryAfterError(): void {
  flow?.session.error?.retry();
}

class SessionFlow {
  private readonly started = new Date().toISOString();
  /** Learn mode: the review of the player's move at each ply index, for the habit counts at the end. */
  private readonly reviews: (MoveReview | undefined)[] = [];
  /** Rated mode: the lock that marks this game as alive (see rated-game-recovery.ts), once the player has moved. */
  private lock: ReturnType<typeof holdRatedGameLock> | null = null;
  /** Rated mode: the last write of the in-progress marker; the final save waits for it. */
  private markerSaved: Promise<void> = Promise.resolve();

  constructor(
    readonly session: Session,
    private readonly analysis: Analysis,
    private readonly rng: () => number,
  ) {}

  release(): void {
    this.lock?.release();
  }

  /** Rated mode, once the player has moved: writes the game so far, so a reload still counts it. */
  private saveProgress(): void {
    const { session } = this;
    if (session.mode !== 'rated' || !session.game.plies.some((ply) => ply.side === session.side)) return;
    const marker = { id: session.id, date: this.started, side: session.side, level: session.level.id, moves: session.game.plies.map((ply) => ply.move) };
    const lock = (this.lock ??= holdRatedGameLock(session.id));
    this.markerSaved = this.markerSaved
      .then(() => lock.ready)
      .then(() => saveRatedGameInProgress(marker))
      .catch((error: unknown) => console.error('Saving the Rated game in progress failed', error));
  }

  /** True while `game` is still the session's position and the session is still current. */
  private live(game: Game): boolean {
    return flow === this && this.session.game === game;
  }

  private fail(message: string, retry: () => void): void {
    this.session.phase = 'error';
    this.session.error = { message, retry };
    changed();
  }

  nextTurn(): void {
    const { session } = this;
    this.saveProgress();
    if (session.game.status.result !== 'ongoing') {
      void this.finish();
      return;
    }
    if (session.game.sideToMove === session.side) this.playerTurn();
    else void this.botTurn();
  }

  private playerTurn(): void {
    const { session } = this;
    session.phase = 'player';
    session.error = null;
    changed();
    if (session.mode !== 'learn') return;
    // Prefetch the coach sheet of this position: the threat question needs it, and the review of the next move reuses its searches.
    const game = session.game;
    const { oracle, engine } = this.analysis;
    const started = performance.now();
    buildCoachSheet(game.fen, { oracle, engine, ...LEARN_SEARCH }).then(
      (coach) => {
        timings.coachPrefetchMs.push(Math.round(performance.now() - started));
        if (!this.live(game) || !session.threatWarnings || session.phase !== 'player') return;
        session.threat = threatWarning(explainPosition(coach, oracle));
        session.threatRevealed = false;
        changed();
      },
      (error: unknown) => console.warn('Coach prefetch failed', error),
    );
  }

  async onPlayerMove(uci: string): Promise<void> {
    const { session } = this;
    if (session.phase !== 'player' || session.game.sideToMove !== session.side) return;
    const before = session.game;
    session.game = playMove(before, uci);
    session.threat = null;
    session.threatRevealed = false;
    session.highlights = [];
    session.feedback = null;
    session.showReasons = false;
    // Learn mode reviews every move of the player, also one that ends the game: a third repetition or perpetual check that throws a game away stops like any mistake, and only "Giữ nước" ends the game.
    if (session.mode !== 'learn') {
      this.nextTurn();
      return;
    }
    session.phase = 'reviewing';
    changed();
    const game = session.game;
    const started = performance.now();
    try {
      const { oracle, engine } = this.analysis;
      const review = await reviewMove(before.fen, uci, { oracle, engine, game: before, ...LEARN_SEARCH });
      if (!this.live(game)) return;
      this.reviews[before.plies.length] = review;
      timings.learnReviewMs.push(Math.round(performance.now() - started));
      const feedback = moveFeedback(review, explainMoveReview(review));
      session.feedback = feedback;
      if (feedback.kind === 'stop') {
        session.phase = 'stopped';
        session.highlights = feedback.squares;
        changed();
        return;
      }
    } catch (error) {
      if (!this.live(game)) return;
      console.warn('Move review failed', error);
      this.reviews[before.plies.length] = undefined;
      session.feedback = { kind: 'quiet', text: 'Thầy chưa xem được nước này.', squares: [] };
    }
    this.nextTurn();
  }

  takeBack(): void {
    const { session } = this;
    if (session.phase !== 'stopped') return;
    session.game = undo(session.game, 1);
    session.feedback = null;
    session.showReasons = false;
    session.highlights = [];
    this.nextTurn();
  }

  keep(): void {
    const { session } = this;
    if (session.phase !== 'stopped') return;
    session.showReasons = false;
    session.highlights = [];
    // The stop panel gives way to a quiet line with the grade, so the player still sees what they kept.
    if (session.feedback?.kind === 'stop') session.feedback = { kind: 'quiet', text: `${session.feedback.grade}. Bạn giữ nước này.`, squares: [] };
    this.nextTurn();
  }

  private async botTurn(): Promise<void> {
    const { session } = this;
    session.phase = 'bot';
    session.error = null;
    changed();
    const game = session.game;
    const started = performance.now();
    let move: string;
    try {
      move = await playBotMove(this.analysis.engine, game, session.level, this.rng);
    } catch (error) {
      if (!this.live(game)) return;
      this.fail(errorText(error, 'Máy chưa đi được nước này. Hãy bấm Thử lại.'), () => void this.botTurn());
      return;
    }
    if (!this.live(game)) return;
    timings.botMoveMs.push(Math.round(performance.now() - started));
    session.game = playMove(game, move);
    this.nextTurn();
  }

  async resign(): Promise<void> {
    const { session } = this;
    if (session.game.status.result !== 'ongoing' || session.phase === 'over') return;
    session.game = resign(session.game, session.side);
    await this.finish();
  }

  private async finish(): Promise<void> {
    const { session } = this;
    const { result, reason } = session.game.status;
    if (result === 'ongoing' || reason === null) return;
    session.phase = 'over';
    session.threat = null;
    session.highlights = [];
    session.end = { sentence: resultSentence(result, reason, session.side), saved: false };
    changed();

    const plies = session.game.plies;
    // Learn mode: the reviews of the moves still in the game (a take-back replaced the review at its ply).
    const learnReviews = this.reviews.flatMap((review, index) => (review && plies[index]?.move === review.move ? [review] : []));
    // Counts are stored only when every move of the player was reviewed; otherwise they stay missing and Progress or Review computes them from a full game review.
    const reviewedAll = learnReviews.length === plies.filter((ply) => ply.side === session.side).length;
    const stored: StoredGame = {
      id: session.id,
      date: new Date().toISOString(),
      side: session.side,
      level: session.level.id,
      mode: session.mode,
      moves: plies.map((ply) => ply.move),
      result,
      reason,
      ...(session.mode === 'learn' && reviewedAll ? { habits: habitCounts(learnReviews) } : {}),
    };
    let recorded = stored;
    try {
      await this.markerSaved;
      if (session.mode === 'rated') {
        // The rating is read and updated inside the save's transaction; a game already recorded (by the start-up recovery in another tab) keeps its one rating change, and its stored result is the one shown.
        recorded = await saveFinishedGame(stored, rateBotGame(stored));
        const sentence = recorded.result === result && recorded.reason === reason ? session.end.sentence : resultSentence(recorded.result, recorded.reason, session.side);
        session.end = { ...session.end, sentence, ...(recorded.ratingChange ? { rating: recorded.ratingChange } : {}), saved: true };
      } else {
        await saveFinishedGame(stored);
        session.end = { ...session.end, saved: true };
      }
    } catch (error) {
      this.fail(errorText(error, 'Không lưu được ván cờ. Hãy bấm Thử lại.'), () => void this.finish());
      return;
    }
    this.release();
    if (flow === this) changed();
    // Rated games: the habit counts come from the game review, run after the result is saved while no other game is played. A new game stops it; Progress or the game's Review computes the counts later.
    if (session.mode === 'rated') {
      const review = new AbortController();
      backgroundReview = review;
      storeGameHabits(recorded, this.analysis, review.signal).then(
        () => backgroundReview === review && (backgroundReview = null),
        (error: unknown) => {
          if (!review.signal.aborted) console.error('Reviewing the Rated game failed', error);
        },
      );
    }
  }
}
