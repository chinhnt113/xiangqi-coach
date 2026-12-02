// Notes about engine-checked captures, for the side to move ("bạn"): real threats, verified opportunities, traps, captures that are not best, and false alarms.
//
// Rules the wording follows:
// - Winning or losing material is said only from engine verdicts. A static detector may say a piece "nhắm" another, never that a capture wins.
// - A real threat gets no pawn figure. It is judged after a null move, which hands the opponent two moves in a row and inflates the gain (a pawn can show as 3.5). False alarms and traps keep their figure, measured against the attacker's own best move.
// - An amount involving a mate score is never a pawn count: it becomes "quyết định ván cờ" or "thua hẳn".

import { parseFen } from '../board/parse-fen.js';
import type { CoachSheet } from './build-coach-sheet.js';
import { captureClaims, claimSquares, type CaptureClaim } from './capture-claims.js';
import { note, pawnsAbout, scoreValue, type CoachNote } from './coach-note.js';
import { lineToVietnamese, moveToVietnamese, pieceNamer } from './vietnamese-notation.js';

export interface CaptureNotes {
  readonly threats: CoachNote[];
  readonly opportunities: CoachNote[];
  readonly traps: CoachNote[];
  readonly lesserCaptures: CoachNote[];
  readonly falseAlarms: CoachNote[];
}

/** Plies of a line quoted in a note. */
export const LINE_PLIES = 6;

export const WHY: Readonly<Record<NonNullable<CaptureClaim['why']>, string>> = {
  undefended: 'không có quân nào bảo vệ',
  'cheaper-attacker': 'quân tấn công rẻ hơn nó, nên ăn xong bị ăn lại vẫn lời',
};

const namerFor = (claim: CaptureClaim) => pieceNamer([claim.attacker, claim.target, ...(claim.screen ? [claim.screen] : [])]);

/** "xe đen" or "pháo đen (ăn qua ngòi là tốt đỏ)". */
export function attackerPhrase(claim: CaptureClaim): string {
  const name = namerFor(claim);
  return claim.screen ? `${name(claim.attacker)} (ăn qua ngòi là ${name(claim.screen)})` : name(claim.attacker);
}

export function targetName(claim: CaptureClaim): string {
  return namerFor(claim)(claim.target);
}

export function captureNotes(coach: CoachSheet): CaptureNotes {
  const { sheet, candidates } = coach;
  const board = parseFen(sheet.fen);
  const bestValue = scoreValue(sheet.engine?.lines[0]);
  const out: CaptureNotes = { threats: [], opportunities: [], traps: [], lesserCaptures: [], falseAlarms: [] };

  for (const claim of captureClaims(sheet)) {
    const squares = claimSquares(claim);
    const target = targetName(claim);
    const by = attackerPhrase(claim);
    const why = claim.why ? WHY[claim.why] : null;

    if (claim.owner === 'theirs') {
      if (claim.status === 'confirmed') {
        out.threats.push(note('threat', `Nguy hiểm: ${target} đang bị ${by} nhắm${why ? `, và ${why}` : ''}. Nếu bạn bỏ mặc, đối phương ăn được và engine xác nhận nước ăn đó tốt cho họ.`, squares));
      } else {
        const amount = pawnsAbout(claim.lossCp);
        const outcome = amount ? `đối phương kém nước tốt nhất của họ ${amount}` : 'đối phương thua hẳn';
        const looks = claim.why === 'undefended' ? `${target} trông như bị bỏ ngỏ, nhưng nếu ${by} ăn` : `${target} đang bị ${by} nhắm, nhưng nếu ăn`;
        out.falseAlarms.push(note('false_alarm', `Không cần hoảng: ${looks} thì ${outcome}.`, squares));
      }
      continue;
    }

    const move = moveToVietnamese(board, claim.move);
    if (claim.status === 'confirmed') {
      out.opportunities.push(note('opportunity', `Cơ hội: bạn ăn được ${target} bằng ${move}${why ? `, vì ${why}` : ''}. Engine xác nhận nước ăn này tốt.`, squares));
      continue;
    }
    const loss = pawnsAbout(claim.lossCp) ?? 'một khoảng quyết định ván cờ';
    // ponytail: "worse than equal after the grab" stands in for "the grab loses"; a side already lost reads every capture as a trap.
    if (bestValue - claim.lossCp < 0) {
      const line = candidates.find((c) => c.move === claim.move)?.pv.slice(0, LINE_PLIES);
      const course = line ? ` Diễn biến: ${lineToVietnamese(board, line)}.` : '';
      out.traps.push(note('trap', `Cạm bẫy: ${move} ăn ${target} trông được lợi, nhưng sau đó bạn kém nước tốt nhất ${loss}.${course}`, squares));
    } else {
      out.lesserCaptures.push(note('lesser_capture', `${move} ăn được ${target}, nhưng chưa phải nước tốt nhất: kém ${loss}.`, squares));
    }
  }
  return out;
}
