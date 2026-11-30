// Build a blind labeling sheet (printable HTML) and an empty label template (JSON) from a position list.
// Usage: npx tsx scripts/make-labeling-sheet.ts --in data/positions-to-label.example.json \
//          --out-html sheet.html --out-template labels.json
// Entries: { id, source, fen } or { id, source, moves: [UCI 0-9], ply } (moves played from the start position).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { renderLabelingSheet, type ResolvedPosition } from '../src/evaluation/labeling-sheet-html.js';
import { POSITION_SOURCES, type LabeledPosition, type PositionSource } from '../src/evaluation/label-types.js';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

/** Resolve every entry to a legal FEN. Throws an error naming the offending id. */
export function resolvePositions(raw: unknown, oracle: RulesOracle): (ResolvedPosition & { source: PositionSource })[] {
  if (!Array.isArray(raw)) throw new Error('input must be a JSON array');
  const seen = new Set<string>();
  return raw.map((e: unknown, i) => {
    const o = (typeof e === 'object' && e !== null ? e : {}) as Record<string, unknown>;
    if (typeof o.id !== 'string' || o.id === '') throw new Error(`entry [${i}]: id must be a non-empty string`);
    const id = o.id;
    if (seen.has(id)) throw new Error(`${id}: duplicate id`);
    seen.add(id);
    if (typeof o.source !== 'string' || !(POSITION_SOURCES as readonly string[]).includes(o.source)) {
      throw new Error(`${id}: source must be one of ${POSITION_SOURCES.join(', ')}`);
    }
    const source = o.source as PositionSource;
    let fen: string;
    if (typeof o.fen === 'string') fen = o.fen;
    else if (Array.isArray(o.moves) && o.moves.every((m) => typeof m === 'string')) {
      const ply = o.ply;
      if (typeof ply !== 'number' || !Number.isInteger(ply) || ply < 0 || ply > o.moves.length) {
        throw new Error(`${id}: ply must be an integer between 0 and ${o.moves.length}`);
      }
      try {
        fen = oracle.playMoves(START_FEN, (o.moves as string[]).slice(0, ply));
      } catch (err) {
        throw new Error(`${id}: ${(err as Error).message}`);
      }
    } else throw new Error(`${id}: needs either "fen" or "moves" plus "ply"`);
    if (!oracle.isLegalFen(fen)) throw new Error(`${id}: illegal FEN "${fen}"`);
    return { id, source, fen };
  });
}

export function emptyTemplate(positions: readonly (ResolvedPosition & { source: PositionSource })[]): LabeledPosition[] {
  return positions.map((p) => ({
    id: p.id,
    fen: p.fen,
    source: p.source,
    labels: {
      hanging: [],
      cannonThreats: [],
      pins: [],
      openFiles: { open: [], semiOpenForRed: [], semiOpenForBlack: [] },
      palaceWeakPoints: { red: [], black: [] },
    },
    notes: '',
  }));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { in: { type: 'string' }, 'out-html': { type: 'string' }, 'out-template': { type: 'string' } },
  });
  if (!values.in || (!values['out-html'] && !values['out-template'])) {
    throw new Error('usage: --in <file.json> [--out-html <file>] [--out-template <file.json>]');
  }
  const oracle = createRulesOracle(await loadFfishNode());
  const positions = resolvePositions(JSON.parse(readFileSync(values.in, 'utf8')), oracle);
  const write = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  if (values['out-html']) write(values['out-html'], renderLabelingSheet(positions));
  if (values['out-template']) write(values['out-template'], JSON.stringify(emptyTemplate(positions), null, 2) + '\n');
  console.log(`${positions.length} positions resolved`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
