// PV-diff goals and move effects on hand-picked lines, and their Vietnamese sentence. No engine: lines are given directly, except the last case, which runs the whole coach sheet over a scripted engine.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { buildCoachSheet } from '../../src/coach/build-coach-sheet.js';
import { explainGoals } from '../../src/coach/explain-goals.js';
import { explainPosition } from '../../src/coach/explain-position.js';
import { moveEffects } from '../../src/coach/move-effects.js';
import { pvGoals, type PvGoals } from '../../src/coach/pv-goals.js';
import { expectCleanNotes, scriptedEngine } from './scripted-engine.js';

const start = parseFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w');
let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

const goals = (pv: string[]): PvGoals => {
  const g = pvGoals(start, pv, oracle);
  if (!g) throw new Error('expected goals');
  return g;
};

describe('pvGoals', () => {
  it('counts an exchange in the line for both sides', () => {
    // Red's cannon takes the h9 horse over the h7 cannon; the i9 chariot takes back.
    const g = goals(['g3g4', 'g6g5', 'h2h9', 'i9h9']);
    expect(g.plies).toBe(4);
    expect(g.captures.map((c) => [c.by, c.kind])).toEqual([['red', 'horse'], ['black', 'cannon']]);
    expect(g.materialGain).toBe(-0.5);
    expect(explainGoals(g).text).toMatch(/hai bên đổi quân \(bạn ăn mã, mất pháo\)/);
  });

  it('grows the window past a capture so it does not stop mid-exchange', () => {
    expect(goals(['g3g4', 'g6g5', 'c3c4', 'c6c5', 'h2h9', 'i9h9', 'a3a4', 'a6a5', 'i3i4', 'i6i5']).plies).toBe(8);
    // A short line that ends on one more capture keeps it, at an odd length.
    expect(goals(['g3g4', 'g6g5', 'h2h9']).plies).toBe(3);
  });

  it('reports chariot development, and says so plainly when nothing measured changes', () => {
    expect(explainGoals(goals(['a0a1', 'a9a8'])).text).toMatch(/đưa một xe ra trận/);
    const quiet = explainGoals(goals(['a3a4', 'i6i5']));
    expect(quiet.text).toMatch(/không thay đổi rõ/);
    expect(quiet.squares).toEqual([]);
    expect(pvGoals(start, ['g3g4'], oracle)).toBeNull();
  });

  it('tells a line that gives up material as a sacrifice', () => {
    const sacrifice: PvGoals = {
      ...goals(['a0a1', 'a9a8']),
      materialGain: -3,
      captures: [
        { ply: 2, by: 'black', kind: 'horse', square: 'b0', value: 4 },
        { ply: 3, by: 'red', kind: 'soldier', square: 'c6', value: 1 },
      ],
    };
    expect(explainGoals(sacrifice).text).toMatch(/bạn bỏ ra 3 điểm quân \(mất mã, ăn tốt\) để lấy thế cờ/);
  });
});

describe('moveEffects', () => {
  it('a soldier move off a horse leg frees the horse, and the best-move note says so', async () => {
    // After the central cannon opening, c6c5 opens the c7 horse's jumps to b5 and d5.
    const fen = 'r1bakabr1/9/1cn3nc1/p1p1p1pRp/9/9/P1P1P1P1P/1C2C1N2/9/RNBAKAB2 b';
    expect(moveEffects(parseFen(fen), 'c6c5', oracle).frees).toEqual([{ square: 'c7', kind: 'horse', gain: 2 }]);
    const engine = scriptedEngine(oracle, [{ fen, moves: { c6c5: 0 } }]);
    const coach = await buildCoachSheet(fen, { oracle, engine, depth: 1, multipv: 1 });
    const notes = explainPosition(coach, oracle);
    const best = notes.find((n) => n.topic === 'best_move');
    expect(best?.text).toMatch(/mở đường cho mã đen/);
    expect(best?.squares).toEqual(expect.arrayContaining(['c6', 'c5', 'c7']));
    expectCleanNotes(notes);
  });

  it('records capture, check, development and newly hanging pieces', () => {
    // The chariot leaves its starting corner a0, so it develops; from c0, an elephant square, it would not.
    const take = moveEffects(parseFen('4k4/9/9/9/n8/9/9/9/9/R2K5 w'), 'a0a5', oracle);
    expect(take).toMatchObject({ piece: 'chariot', captures: 'horse', givesCheck: false, develops: true });
    expect(moveEffects(parseFen('4k4/9/9/9/2n6/9/9/9/9/2RK5 w'), 'c0c5', oracle).develops).toBe(false);
    // The general on e0 guards the horse on e1 against the black chariot; stepping aside leaves the horse hanging.
    expect(moveEffects(parseFen('5k3/9/9/9/4r4/9/9/9/4N4/4K4 w'), 'e0d0', oracle).leavesHanging).toEqual(['e1']);
    const effects = moveEffects(parseFen('4k4/9/9/9/9/9/9/9/9/2RK5 w'), 'c0c9', oracle);
    expect(effects.givesCheck).toBe(true);
  });
});
