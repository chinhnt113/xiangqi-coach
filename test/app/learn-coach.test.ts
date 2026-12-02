import { describe, expect, it } from 'vitest';
import type { CoachNote, MoveReview, ReviewReason } from '../../src/coach/index.js';
import { HABITS } from '../../src/coach/index.js';
import { moveFeedback, threatWarning } from '../../app/play/learn-coach.js';

const n = (topic: string, squares: string[] = []): CoachNote => ({ topic, text: topic, squares });
const review = (grade: MoveReview['grade'], kinds: ReviewReason['kind'][] = [], scoreCp = -300): Pick<MoveReview, 'grade' | 'reasons' | 'move' | 'played'> => ({
  grade,
  move: 'h2e2',
  // Only the score is read from the played line.
  played: { scoreCp, mate: null } as MoveReview['played'],
  // Only the kind is read by moveFeedback.
  reasons: kinds.map((kind) => ({ kind }) as ReviewReason),
});

describe('moveFeedback', () => {
  it('stops on a blunder with the habit question and squares that do not reveal the better move', () => {
    const notes = [n('grade', ['h2e2', 'b0c2']), n('ignored_threat', ['c6', 'c9']), n('missed_mate', ['a0a9']), n('question')];
    const feedback = moveFeedback(review('blunder', ['ignored_threat', 'missed_mate']), notes);
    expect(feedback).toMatchObject({ kind: 'stop', grade: 'Sai lầm lớn', squares: ['c6', 'c9'], reasons: notes });
    if (feedback.kind !== 'stop') throw new Error('expected stop');
    expect(feedback.question).toBe(`${HABITS.ignored_threat.question} ${HABITS.missed_mate.question}`);
  });

  it('stops on a missed capture that still holds the position, labelled as a missed chance', () => {
    expect(moveFeedback(review('blunder', ['missed_capture'], 50), [n('missed_capture', ['e2', 'e6'])])).toMatchObject({ kind: 'stop', grade: 'Bỏ lỡ cơ hội', squares: ['e2', 'e6'] });
    expect(moveFeedback(review('blunder', ['missed_capture'], -200), [])).toMatchObject({ kind: 'stop', grade: 'Sai lầm lớn' });
  });

  it('stops on a mistake and falls back to the played move squares when every note would reveal the answer', () => {
    const feedback = moveFeedback(review('mistake', ['positional']), [n('grade', ['h2', 'e2', 'b0', 'c2']), n('positional', ['h2', 'e2', 'b0', 'c2'])]);
    expect(feedback).toMatchObject({ kind: 'stop', squares: ['h2', 'e2'], question: HABITS.positional.question });
  });

  it('keeps playing with a quiet note on an inaccuracy or a good move', () => {
    expect(moveFeedback(review('inaccuracy', ['missed_capture']), [])).toEqual({ kind: 'quiet', text: `Chưa chính xác. Hỏi lại mình: ${HABITS.missed_capture.question}`, squares: [] });
    expect(moveFeedback(review('good'), [])).toEqual({ kind: 'quiet', text: 'Nước tốt.', squares: [] });
    expect(moveFeedback(review('best'), [])).toEqual({ kind: 'quiet', text: 'Nước tốt nhất.', squares: [] });
  });
});

describe('threatWarning', () => {
  it('asks the threat question only when a threat note exists', () => {
    expect(threatWarning([n('eval'), n('best_move', ['a0'])])).toBeNull();
    const threat = n('threat', ['c6', 'c9']);
    expect(threatWarning([n('eval'), threat, n('false_alarm')])).toEqual({ question: HABITS.ignored_threat.question, notes: [threat] });
  });
});
