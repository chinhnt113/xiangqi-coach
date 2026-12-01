// End-to-end coach checks against real Pikafish. Skipped when PIKAFISH_BIN is unset (see README, Engine).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { buildCoachSheet } from '../../src/coach/build-coach-sheet.js';
import { captureClaims } from '../../src/coach/capture-claims.js';
import { explainPosition } from '../../src/coach/explain-position.js';
import { explainMoveReview } from '../../src/coach/explain-review.js';
import { reviewGame } from '../../src/coach/game-review.js';
import { reviewMove } from '../../src/coach/move-review.js';
import { createGame, playMoves } from '../../src/game/game-record.js';
import { createNativeTransport } from '../../src/engine/native-transport.js';
import { UciEngine } from '../../src/engine/uci-engine.js';
import { expectCleanNotes } from './scripted-engine.js';

const LONE_HORSE = '4k4/9/9/9/2n6/9/9/9/9/2RK5';
// Red's cannon on h9 hangs to the i9 chariot; the g3 pawn only looks loose.
const HANGING_CANNON = 'rn1akabCr/9/b5c2/p1p1p1p1p/1c5C1/9/P1P1P1P1P/9/4A4/RNBAK1BNR w';

describe.skipIf(!process.env.PIKAFISH_BIN)('coach with native Pikafish', () => {
  let oracle: RulesOracle;
  let engine: UciEngine;
  beforeAll(async () => {
    oracle = createRulesOracle(await loadFfishNode());
    engine = new UciEngine(createNativeTransport());
  });
  afterAll(() => engine.close());
  const coachSheet = (fen: string) => buildCoachSheet(fen, { oracle, engine, depth: 10, multipv: 3 });

  it('confirms a free horse as a target, and the best move takes it', async () => {
    const coach = await coachSheet(`${LONE_HORSE} w`);
    expect(captureClaims(coach.sheet)).toMatchObject([{ owner: 'ours', move: 'c0c5', status: 'confirmed', why: 'undefended' }]);
    expect(coach.candidates[0]).toMatchObject({ move: 'c0c5', lossCp: 0, effects: { captures: 'horse' } });
  });

  it('confirms the same horse as a threat when its owner is to move, and the best move rescues it', async () => {
    const coach = await coachSheet(`${LONE_HORSE} b`);
    expect(captureClaims(coach.sheet)).toMatchObject([{ owner: 'theirs', move: 'c0c5', status: 'confirmed' }]);
    expect(coach.candidates[0]?.effects.rescues).toContain('c5');
  });

  // Found by playing seeded random games: static analysis sees a free pawn, the engine shows taking it costs more than it wins.
  it('refutes grabbing an undefended pawn that the engine shows to lose', async () => {
    const coach = await coachSheet('rn1ak1bn1/4a4/b5c1r/p1p1p1p1p/8P/2P6/P2cP1P2/N3C3B/R4C2R/2BAKA1N1 b');
    const grab = captureClaims(coach.sheet).find((c) => c.move === 'd3g3');
    expect(grab).toMatchObject({ owner: 'ours', status: 'refuted', why: 'undefended' });
    expect(grab?.lossCp).toBeGreaterThan(50);
  });

  it('reports no winnable capture of the horse-guarded central pawn', async () => {
    // After 1. h2e2 b9c7 the e6 pawn is guarded by the c7 horse.
    const coach = await coachSheet('r1bakabnr/9/1cn4c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w');
    expect(captureClaims(coach.sheet).some((c) => c.target.square === 'e6' && c.status === 'confirmed')).toBe(false);
    expect(coach.sheet.facts.some((f) => f.type === 'cannonThreat' && f.attacker === 'C@e2' && f.target === 'p@e6')).toBe(true);
  });

  it('writes the hanging-cannon notes: threat, rescue, false alarm', async () => {
    const coach = await coachSheet(HANGING_CANNON);
    const claims = captureClaims(coach.sheet);
    expect(claims.find((c) => c.target.square === 'g3')).toMatchObject({ owner: 'theirs', status: 'refuted' });
    const notes = explainPosition(coach, oracle);
    expectCleanNotes(notes);
    const text = (topic: string) => notes.find((n) => n.topic === topic)?.text ?? '';
    expect(text('threat')).toMatch(/pháo đỏ đang bị xe đen nhắm/);
    expect(text('best_move')).toMatch(/^Nước tốt nhất: Pháo trước thoái 3\..*cứu pháo đỏ/);
    expect(text('false_alarm')).toMatch(/tốt đỏ/);
  });

  it('grades walking the general while the horse hangs as a blunder for ignoring the threat', async () => {
    const review = await reviewMove(`${LONE_HORSE} b`, 'e9e8', { oracle, engine, depth: 10, multipv: 3 });
    expect(review.grade).toBe('blunder');
    expect(review.reasons.map((r) => r.kind)).toContain('ignored_threat');
    expectCleanNotes(explainMoveReview(review));
  });

  // Pikafish refuses a 60-move counter above 119, so the position after this move cannot be searched. The move ends the game in a draw by the 60-move rule.
  it('reviews a move that ends the game by the 60-move rule without searching the position after it', async () => {
    const review = await reviewMove('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 119 60', 'i0i1', { oracle, engine, depth: 10, multipv: 4 });
    expect(review.played).toMatchObject({ move: 'i0i1', scoreCp: 0, mate: null, wdl: [0, 1000, 0] });
    expectCleanNotes(explainMoveReview(review));
  });

  // A lone red chariot against the black general; quiet chariot moves repeat the same positions.
  const LONE_CHARIOT = '3k5/9/9/9/9/9/9/9/9/4K3R w - - 0 1';
  const REPEATING = ['i0i2', 'd9d8', 'i2i1', 'd8d9', 'i1i2', 'd9d8', 'i2i1', 'd8d9'];

  it('grades a repetition that draws a won game by the game history, not by the bare position', async () => {
    const game = playMoves(createGame(LONE_CHARIOT), REPEATING);
    const options = { oracle, engine, depth: 10, multipv: 4 };
    const fresh = await reviewMove(game.fen, 'i1i2', options);
    expect(fresh.reasons.map((r) => r.kind)).not.toContain('ends_game');
    const review = await reviewMove(game.fen, 'i1i2', { ...options, game });
    expect(review.played.wdl).toEqual([0, 1000, 0]);
    expect(review.grade).toBe('blunder');
    expect(review.reasons[0]).toEqual({ kind: 'ends_game', reason: 'repetition' });
    const notes = explainMoveReview(review);
    expectCleanNotes(notes);
    expect(notes.find((n) => n.topic === 'ends_game')?.text).toMatch(/lặp lại thế cờ lần thứ ba/);
  });

  it('grades the third perpetual check as a lost game', async () => {
    const game = playMoves(createGame(LONE_CHARIOT), ['i0i9', 'd9d8', 'i9i8', 'd8d9', 'i8i9', 'd9d8', 'i9i8', 'd8d9']);
    const review = await reviewMove(game.fen, 'i8i9', { oracle, engine, depth: 10, multipv: 4, game });
    expect(review.grade).toBe('blunder');
    expect(review.reasons[0]).toEqual({ kind: 'ends_game', reason: 'perpetual_check' });
    expect(review.best.move).not.toBe('i8i9');
    expectCleanNotes(explainMoveReview(review));
  });

  it('passes the history through a game review', async () => {
    const game = await reviewGame([...REPEATING, 'i1i2'], { oracle, engine, fen: LONE_CHARIOT, side: 'red', depth: 10, multipv: 4 });
    expect(game.reviews.at(-1)).toMatchObject({ ply: 9, move: 'i1i2', reasons: [{ kind: 'ends_game', reason: 'repetition' }] });
    expect(game.habits.map((h) => h.kind)).toContain('ends_game');
  });

  it('gives the same sheet for the same position whatever ran before', async () => {
    const first = await coachSheet(HANGING_CANNON);
    await coachSheet(`${LONE_HORSE} b`);
    const again = await coachSheet(HANGING_CANNON);
    expect(again.sheet).toEqual(first.sheet);
  });
});
