// Compare one fact sheet with the hand labels of the same position, detector by detector.
// Pure functions: no engine, no I/O, so the scoring rules are unit-testable on hand-made fact sheets.
//
// Tactical detectors (hanging pieces, cannon threats, pins) are matched as sets of item keys and give
// true positives, false positives and false negatives. A threat the engine marked `refuted` is not a
// claim, so it never counts; `confirmed` and `unchecked` threats do. Field detectors (open files,
// palace weak points) are scored as agreement over a fixed set of fields: the 9 files and the 18
// palace points.

import type { Side } from '../board/board-types.js';
import type { Fact, FactSheet, FileLetter } from '../fact-sheet/fact-types.js';
import type { CannonThreatLabel, LabeledPosition, PinLabel } from './label-types.js';

export type TacticalDetector = 'hanging' | 'cannonThreats' | 'pins';
export type FieldDetector = 'openFiles' | 'palaceWeakPoints';
export const TACTICAL_DETECTORS: readonly TacticalDetector[] = ['hanging', 'cannonThreats', 'pins'];
export const FIELD_DETECTORS: readonly FieldDetector[] = ['openFiles', 'palaceWeakPoints'];

/** Item keys per outcome. Keys are readable, e.g. "N@g7" or "C@e2 -> p@e6 (direct)". */
export interface TacticalMatch {
  readonly truePositives: readonly string[];
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
}

export interface FieldDisagreement {
  /** File letter or palace square. */
  readonly field: string;
  readonly predicted: string;
  readonly labeled: string;
}

export interface FieldMatch {
  readonly total: number;
  readonly agreed: number;
  readonly disagreements: readonly FieldDisagreement[];
}

export interface PositionComparison {
  readonly id: string;
  readonly fen: string;
  readonly hanging: TacticalMatch;
  readonly cannonThreats: TacticalMatch;
  readonly pins: TacticalMatch;
  readonly openFiles: FieldMatch;
  readonly palaceWeakPoints: FieldMatch;
  /** Hanging or cannon false positives whose engine verdict is `confirmed`: threats the engine wrongly backed. */
  readonly confirmedFalsePositives: readonly string[];
}

export const FILES: readonly FileLetter[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
export const PALACE_SQUARES: Readonly<Record<Side, readonly string[]>> = {
  red: ['d0', 'e0', 'f0', 'd1', 'e1', 'f1', 'd2', 'e2', 'f2'],
  black: ['d7', 'e7', 'f7', 'd8', 'e8', 'f8', 'd9', 'e9', 'f9'],
};

type FileStatus = 'open' | 'semiOpenForRed' | 'semiOpenForBlack' | 'closed';
const LABELED_FILE_STATUSES = ['open', 'semiOpenForRed', 'semiOpenForBlack'] as const;

export const hangingKey = (piece: string): string => piece;
export const cannonKey = (t: Pick<CannonThreatLabel, 'attacker' | 'target' | 'kind'>): string =>
  `${t.attacker} -> ${t.target} (${t.kind})`;
export const pinKey = (p: Pick<PinLabel, 'pinned' | 'pinner' | 'kind'>): string => `${p.pinned} pinned by ${p.pinner} (${p.kind})`;

/** Set comparison of predicted and labeled keys; duplicates on either side count once. */
export function matchSets(predicted: Iterable<string>, labeled: Iterable<string>): TacticalMatch {
  const p = new Set(predicted);
  const l = new Set(labeled);
  return {
    truePositives: [...p].filter((k) => l.has(k)),
    falsePositives: [...p].filter((k) => !l.has(k)),
    falseNegatives: [...l].filter((k) => !p.has(k)),
  };
}

function matchFields(fields: readonly string[], predicted: (f: string) => string, labeled: (f: string) => string): FieldMatch {
  const disagreements: FieldDisagreement[] = [];
  for (const field of fields) {
    const p = predicted(field);
    const l = labeled(field);
    if (p !== l) disagreements.push({ field, predicted: p, labeled: l });
  }
  return { total: fields.length, agreed: fields.length - disagreements.length, disagreements };
}

/** Threat keys claimed by the fact sheet (refuted ones excluded), each with whether any claim was confirmed. */
function claimedThreats(facts: readonly Fact[], keyOf: (f: Fact) => string | null): Map<string, boolean> {
  const claims = new Map<string, boolean>();
  for (const fact of facts) {
    const key = keyOf(fact);
    if (key === null || !('engine' in fact) || fact.engine.status === 'refuted') continue;
    const confirmed = fact.engine.status === 'confirmed';
    claims.set(key, (claims.get(key) ?? false) || confirmed);
  }
  return claims;
}

export function compareFacts(sheet: FactSheet, position: LabeledPosition): PositionComparison {
  const { facts } = sheet;
  const { labels } = position;

  const hangingClaims = claimedThreats(facts, (f) => (f.type === 'hangingPiece' ? hangingKey(f.piece) : null));
  const cannonClaims = claimedThreats(facts, (f) => (f.type === 'cannonThreat' ? cannonKey(f) : null));
  const hanging = matchSets(hangingClaims.keys(), labels.hanging.map(hangingKey));
  const cannonThreats = matchSets(cannonClaims.keys(), labels.cannonThreats.map(cannonKey));
  const pins = matchSets(
    facts.flatMap((f) => (f.type === 'pin' ? [pinKey(f)] : [])),
    labels.pins.map(pinKey),
  );

  const predictedFile = new Map<string, FileStatus>();
  for (const f of facts) if (f.type === 'openFile') predictedFile.set(f.file, f.status);
  const labeledFile = (file: string): FileStatus =>
    LABELED_FILE_STATUSES.find((status) => labels.openFiles[status].includes(file)) ?? 'closed';
  const openFiles = matchFields(FILES, (file) => predictedFile.get(file) ?? 'closed', labeledFile);

  const predictedWeak = new Set<string>();
  for (const f of facts) if (f.type === 'palaceSafety') for (const s of f.weakPoints) predictedWeak.add(`${f.side}:${s}`);
  const labeledWeak = new Set([
    ...labels.palaceWeakPoints.red.map((s) => `red:${s}`),
    ...labels.palaceWeakPoints.black.map((s) => `black:${s}`),
  ]);
  const palaceFields = [...PALACE_SQUARES.red.map((s) => `red:${s}`), ...PALACE_SQUARES.black.map((s) => `black:${s}`)];
  const weakness = (set: Set<string>) => (field: string) => (set.has(field) ? 'weak' : 'not weak');
  const palace = matchFields(palaceFields, weakness(predictedWeak), weakness(labeledWeak));
  // Report palace fields by square only ("d9"); the side is implied because the two palaces do not overlap.
  const palaceWeakPoints: FieldMatch = {
    ...palace,
    disagreements: palace.disagreements.map((d) => ({ ...d, field: d.field.split(':')[1] ?? d.field })),
  };

  const confirmedFalsePositives = [
    ...hanging.falsePositives.filter((k) => hangingClaims.get(k) === true),
    ...cannonThreats.falsePositives.filter((k) => cannonClaims.get(k) === true),
  ];

  return { id: position.id, fen: position.fen, hanging, cannonThreats, pins, openFiles, palaceWeakPoints, confirmedFalsePositives };
}

/**
 * Label errors the schema validator does not catch but that would silently skew field agreement:
 * a palace weak point outside that side's palace, or a file listed under two statuses.
 */
export function labelConsistencyErrors(position: LabeledPosition): string[] {
  const errors: string[] = [];
  for (const side of ['red', 'black'] as const) {
    for (const square of position.labels.palaceWeakPoints[side]) {
      if (!PALACE_SQUARES[side].includes(square)) errors.push(`${position.id}: palaceWeakPoints.${side} "${square}" is not in ${side}'s palace`);
    }
  }
  for (const file of FILES) {
    const statuses = LABELED_FILE_STATUSES.filter((status) => position.labels.openFiles[status].includes(file));
    if (statuses.length > 1) errors.push(`${position.id}: file ${file} is listed under ${statuses.join(' and ')}`);
  }
  return errors;
}
