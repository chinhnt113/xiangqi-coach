// Position notes on coach sheets built over a scripted engine, so the wording is checked without Pikafish while the fact sheet, engine verdicts and candidates run for real.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { buildCoachSheet } from '../../src/coach/build-coach-sheet.js';
import { captureClaims } from '../../src/coach/capture-claims.js';
import type { CoachNote } from '../../src/coach/coach-note.js';
import { explainPosition } from '../../src/coach/explain-position.js';
import { expectCleanNotes, scriptedEngine, type ScriptedPosition } from './scripted-engine.js';

const LONE_HORSE = '4k4/9/9/9/2n6/9/9/9/9/2RK5';
let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

async function notesFor(fen: string, positions: ScriptedPosition[], multipv = 5): Promise<CoachNote[]> {
  const engine = scriptedEngine(oracle, positions);
  const coach = await buildCoachSheet(fen, { oracle, engine, depth: 2, multipv });
  const notes = explainPosition(coach, oracle);
  expectCleanNotes(notes);
  return notes;
}
const find = (notes: CoachNote[], topic: string): CoachNote => {
  const found = notes.find((n) => n.topic === topic);
  if (!found) throw new Error(`no ${topic} note in ${JSON.stringify(notes.map((n) => n.topic))}`);
  return found;
};

describe('explainPosition', () => {
  it('calls a verified capture an opportunity, named in Vietnamese notation and highlighted', async () => {
    const fen = `${LONE_HORSE} w`;
    const notes = await notesFor(fen, [{ fen, moves: { c0c5: 900, d0d1: 0 } }]);
    const chance = find(notes, 'opportunity');
    expect(chance.text).toMatch(/Cơ hội: bạn ăn được mã đen bằng Xe 7 tiến 5, vì không có quân nào bảo vệ/);
    expect(chance.squares).toEqual(['c0', 'c5']);
    expect(find(notes, 'best_move').text).toMatch(/^Nước tốt nhất: Xe 7 tiến 5\. Nước này ăn mã/);
    expect(find(notes, 'eval').text).toMatch(/Bạn cầm quân Đỏ\. Bạn ưu thế lớn \(engine: \+9,00 cho bạn\)\. Về quân, bạn hơn 5 điểm/);
  });

  it('calls a refuted capture a trap, with the loss in pawns and the line', async () => {
    const fen = `${LONE_HORSE} w`;
    const notes = await notesFor(fen, [{ fen, moves: { d0d1: 0, c0c5: { cp: -300, pv: ['c0c5', 'e9e8'] } } }]);
    expect(notes.some((n) => n.topic === 'opportunity')).toBe(false);
    expect(find(notes, 'trap').text).toBe(
      'Cạm bẫy: Xe 7 tiến 5 ăn mã đen trông được lợi, nhưng sau đó bạn kém nước tốt nhất khoảng 3,0 tốt. Diễn biến: đỏ Xe 7 tiến 5 (ăn mã), đen Tướng 5 tiến 1.',
    );
  });

  it('calls a refuted capture that still leaves the side ahead a lesser capture', async () => {
    const fen = `${LONE_HORSE} w`;
    const notes = await notesFor(fen, [{ fen, moves: { d0d1: 500, c0c5: 300 } }]);
    expect(find(notes, 'lesser_capture').text).toBe('Xe 7 tiến 5 ăn được mã đen, nhưng chưa phải nước tốt nhất: kém khoảng 2,0 tốt.');
  });

  it('never turns a mate score into a pawn count', async () => {
    // Black to move; after a pass Red's capture is the move that mates, so the threat is real and gets no figure.
    const fen = `${LONE_HORSE} b`;
    const passed = `${LONE_HORSE} w`;
    const notes = await notesFor(fen, [
      { fen, moves: { c5b3: -900 } },
      { fen: passed, moves: { c0c5: { mate: 5 }, d0d1: 0 } },
    ]);
    const threat = find(notes, 'threat');
    expect(threat.text).toBe('Nguy hiểm: mã đen đang bị xe đỏ nhắm, và không có quân nào bảo vệ. Nếu bạn bỏ mặc, đối phương ăn được và engine xác nhận nước ăn đó tốt cho họ.');
    expect(threat.squares).toEqual(['c0', 'c5']);
    expect(find(notes, 'best_move').text).toMatch(/Nước tốt nhất: Mã 3 tiến 2\. Nước này cứu mã đen khỏi bị ăn/);

    // A capture that walks into mate is a trap "by a decisive amount", not "999 pawns".
    const red = `${LONE_HORSE} w`;
    const trap = find(await notesFor(red, [{ fen: red, moves: { d0d1: { mate: 3 }, c0c5: -50 } }]), 'trap');
    expect(trap.text).toMatch(/kém nước tốt nhất một khoảng quyết định ván cờ/);
    expect(trap.text).not.toMatch(/\d+,\d tốt/);
  });

  it('calls a threat the engine refutes a false alarm, with its figure', async () => {
    const fen = `${LONE_HORSE} b`;
    const passed = `${LONE_HORSE} w`;
    const notes = await notesFor(fen, [
      { fen, moves: { e9e8: 0 } },
      { fen: passed, moves: { d0d1: 100, c0c5: -200 } },
    ]);
    expect(notes.some((n) => n.topic === 'threat')).toBe(false);
    expect(find(notes, 'false_alarm').text).toBe('Không cần hoảng: mã đen trông như bị bỏ ngỏ, nhưng nếu xe đỏ ăn thì đối phương kém nước tốt nhất của họ khoảng 3,0 tốt.');
    expect(captureClaims((await buildCoachSheet(fen, { oracle, engine: scriptedEngine(oracle, [{ fen: passed, moves: { d0d1: 100, c0c5: -200 } }]), depth: 2 })).sheet)).toMatchObject([
      { owner: 'theirs', move: 'c0c5', status: 'refuted', lossCp: 300, why: 'undefended' },
    ]);
  });

  it('offers equal alternatives and background notes without coordinates', async () => {
    const fen = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';
    const notes = await notesFor(fen, [{ fen, moves: { h2e2: { cp: 30, pv: ['h2e2', 'h9g7', 'h0g2', 'i9h9'] }, b2e2: 20, h0g2: -40 } }]);
    expect(find(notes, 'alternatives').text).toBe('Đi Pháo 8 bình 5 cũng gần tốt như vậy (kém dưới 0,3 tốt).');
    expect(find(notes, 'development')).toEqual({ topic: 'development', text: 'Cả hai xe của bạn chưa ra. Xe là quân mạnh nhất, nên đưa ra sớm.', squares: ['a0', 'i0'] });
    expect(find(notes, 'plan').text).toMatch(/^Trong biến chính \(4 nước tiếp theo, tính cả hai bên\)/);
  });

  it('works without an engine: static notes only', async () => {
    const fen = '4k4/9/9/9/9/9/9/9/4A4/R2K5 w';
    const coach = await buildCoachSheet(fen, { oracle, engine: null });
    const notes = explainPosition(coach, oracle);
    expectCleanNotes(notes);
    expect(coach.candidates).toEqual([]);
    expect(notes.map((n) => n.topic)).toContain('checks');
    expect(find(notes, 'checks').text).toMatch(/^Các nước chiếu bạn đang có: Xe 9 tiến 9\. /);
    expect(find(notes, 'palace').text).toMatch(/Cung bạn còn 1 sĩ và 0 tượng\./);
  });
});
