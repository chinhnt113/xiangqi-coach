// Label file format for the detector evaluation set, plus a runtime validator.
// Piece references look like "N@g7": FEN letter (uppercase Red, lowercase Black) @ UCI square.

import { parseSquareName, squareAt, type PieceKind } from '../board/board-types.js';
import { parseFen } from '../board/parse-fen.js';
import type { RulesOracle } from '../board/rules-oracle.js';

export type PositionSource = 'own-game' | 'composed' | 'engine-arbitrated';
export type CannonThreatKind = 'direct' | 'latent';
export type PinKind = 'line' | 'flyingGeneral' | 'horseLeg';

export interface CannonThreatLabel {
  attacker: string;
  target: string;
  kind: CannonThreatKind;
}

export interface PinLabel {
  pinned: string;
  pinner: string;
  kind: PinKind;
}

export interface PositionLabels {
  /** Hanging pieces, e.g. "N@g7". */
  hanging: string[];
  cannonThreats: CannonThreatLabel[];
  pins: PinLabel[];
  /** File letters a..i. */
  openFiles: { open: string[]; semiOpenForRed: string[]; semiOpenForBlack: string[] };
  /** Squares such as "d9". */
  palaceWeakPoints: { red: string[]; black: string[] };
}

export interface LabeledPosition {
  id: string;
  fen: string;
  source: PositionSource;
  labels: PositionLabels;
  notes: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export const POSITION_SOURCES: readonly PositionSource[] = ['own-game', 'composed', 'engine-arbitrated'];
const CANNON_KINDS: readonly string[] = ['direct', 'latent'];
const PIN_KINDS: readonly string[] = ['line', 'flyingGeneral', 'horseLeg'];

const KIND_LETTER: Readonly<Record<PieceKind, string>> = {
  general: 'k', advisor: 'a', elephant: 'b', horse: 'n', chariot: 'r', cannon: 'c', soldier: 'p',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Validate `json` as LabeledPositions[]; FEN legality comes from the oracle. Collects every error. */
export function validateLabeledPositions(json: unknown, oracle: RulesOracle): ValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(json)) return { ok: false, errors: ['root must be an array of positions'] };
  const seenIds = new Set<string>();

  json.forEach((entry: unknown, index) => {
    if (!isRecord(entry)) {
      errors.push(`[${index}]: entry must be an object`);
      return;
    }
    const id = typeof entry.id === 'string' && entry.id !== '' ? entry.id : '';
    const where = id || `[${index}]`;
    const err = (msg: string) => errors.push(`${where}: ${msg}`);

    if (!id) err('id must be a non-empty string');
    else if (seenIds.has(id)) err('duplicate id');
    else seenIds.add(id);
    if (typeof entry.source !== 'string' || !(POSITION_SOURCES as readonly string[]).includes(entry.source)) {
      err(`source must be one of ${POSITION_SOURCES.join(', ')}`);
    }
    if (typeof entry.notes !== 'string') err('notes must be a string');

    // The FEN gates piece-reference checks: refs are meaningless on an illegal position.
    let cells: ReturnType<typeof parseFen>['cells'] | null = null;
    if (typeof entry.fen !== 'string') err('fen must be a string');
    else if (!oracle.isLegalFen(entry.fen)) err(`illegal FEN "${entry.fen}"`);
    else cells = parseFen(entry.fen).cells;

    const checkSquare = (value: unknown, label: string): void => {
      try {
        parseSquareName(String(value));
      } catch {
        err(`${label}: invalid square "${String(value)}"`);
      }
    };
    const checkRef = (value: unknown, label: string): void => {
      const m = typeof value === 'string' ? /^([KABNRCPkabnrcp])@([a-i][0-9])$/.exec(value) : null;
      if (!m || !m[1] || !m[2]) return void err(`${label}: bad piece reference ${JSON.stringify(value)}, expected like "N@g7"`);
      if (!cells) return;
      const piece = cells[parseSquareName(m[2])];
      const letter = piece ? (piece.side === 'red' ? KIND_LETTER[piece.kind].toUpperCase() : KIND_LETTER[piece.kind]) : null;
      if (letter !== m[1]) err(`${label}: "${value}" but the FEN has ${letter ?? 'nothing'} on ${m[2]}`);
    };
    const list = (value: unknown, label: string): unknown[] => {
      if (Array.isArray(value)) return value;
      err(`${label} must be an array`);
      return [];
    };
    const checkFiles = (value: unknown, label: string): void => {
      for (const f of list(value, label)) if (typeof f !== 'string' || squareAt('abcdefghi'.indexOf(f), 0) === null || f.length !== 1) err(`${label}: invalid file "${String(f)}"`);
    };

    const labels = entry.labels;
    if (!isRecord(labels)) return err('labels must be an object');
    list(labels.hanging, 'hanging').forEach((r, i) => checkRef(r, `hanging[${i}]`));
    list(labels.cannonThreats, 'cannonThreats').forEach((t, i) => {
      if (!isRecord(t)) return err(`cannonThreats[${i}] must be an object`);
      checkRef(t.attacker, `cannonThreats[${i}].attacker`);
      checkRef(t.target, `cannonThreats[${i}].target`);
      if (typeof t.kind !== 'string' || !CANNON_KINDS.includes(t.kind)) err(`cannonThreats[${i}].kind must be direct or latent`);
    });
    list(labels.pins, 'pins').forEach((p, i) => {
      if (!isRecord(p)) return err(`pins[${i}] must be an object`);
      checkRef(p.pinned, `pins[${i}].pinned`);
      checkRef(p.pinner, `pins[${i}].pinner`);
      if (typeof p.kind !== 'string' || !PIN_KINDS.includes(p.kind)) err(`pins[${i}].kind must be line, flyingGeneral or horseLeg`);
    });
    if (!isRecord(labels.openFiles)) err('openFiles must be an object');
    else for (const k of ['open', 'semiOpenForRed', 'semiOpenForBlack']) checkFiles(labels.openFiles[k], `openFiles.${k}`);
    if (!isRecord(labels.palaceWeakPoints)) err('palaceWeakPoints must be an object');
    else for (const k of ['red', 'black']) list(labels.palaceWeakPoints[k], `palaceWeakPoints.${k}`).forEach((s, i) => checkSquare(s, `palaceWeakPoints.${k}[${i}]`));
  });

  return { ok: errors.length === 0, errors };
}
