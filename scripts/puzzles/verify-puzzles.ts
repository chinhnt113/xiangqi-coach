// Verify every puzzle in data/puzzles/puzzles.json against the engine rules of puzzle-line.ts, at
// SEARCH_DEPTH (16): unique best player moves (by MIN_GAP_CP or the only mate), best replies, and a line
// that ends in mate or a material win. Also checks the schema, unique ids and the stored rating.
// Usage: npm run puzzles:verify -- [--file data/puzzles/puzzles.json]
// Needs PIKAFISH_BIN and PIKAFISH_NNUE. Exit 0 when every puzzle passes, 1 otherwise.

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle } from '../../src/board/rules-oracle.js';
import { createEnginePool } from './engine-pool.js';
import { SEARCH_DEPTH, verifyLine, type LineContext } from './puzzle-line.js';
import { rate } from './puzzle-rating.js';
import { puzzleSchemaErrors, type Puzzle } from './puzzle-types.js';

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { file: { type: 'string', default: 'data/puzzles/puzzles.json' } } });
  const raw: unknown = JSON.parse(readFileSync(values.file, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${values.file}: expected an array`);

  const schemaErrors = raw.flatMap((p, i) => puzzleSchemaErrors(p, i));
  const ids = raw.map((p: { id?: unknown }) => p.id);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `${String(id)}: duplicate id`);
  if (schemaErrors.length + duplicates.length > 0) {
    for (const e of [...schemaErrors, ...duplicates]) console.error(e);
    return 1;
  }
  const puzzles = raw as Puzzle[];

  const oracle = createRulesOracle(await loadFfishNode());
  const pool = createEnginePool();
  const started = Date.now();
  let results: string[][];
  try {
    results = await pool.map(puzzles, async (p, analyse) => {
      const ctx: LineContext = { oracle, analyse: (fen, multipv) => analyse(fen, { depth: SEARCH_DEPTH, multipv }) };
      const errors = await verifyLine(ctx, p.fen, p.solution, p.mate);
      if (errors.length === 0) {
        const expected = rate(p.fen, p.solution, p.themes, p.mate);
        if (expected.rating !== p.rating || expected.difficulty !== p.difficulty) {
          errors.push(`rating ${p.rating}/difficulty ${p.difficulty} should be ${expected.rating}/${expected.difficulty}`);
        }
      }
      return errors.map((e) => `${p.id}: ${e}`);
    });
  } finally {
    pool.close();
  }

  const failures = results.flat();
  for (const f of failures) console.error(f);
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  console.log(`${puzzles.length - results.filter((r) => r.length > 0).length}/${puzzles.length} puzzles pass at depth ${SEARCH_DEPTH} (${seconds} s)`);
  return failures.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
