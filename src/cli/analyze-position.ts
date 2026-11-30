// Prints the fact sheet of one position as pretty JSON on stdout, timing on stderr.
// Usage: npm run analyze -- "<fen>" [--depth 14] [--multipv 5] [--movetime ms]
// Needs native Pikafish: PIKAFISH_BIN (and optionally PIKAFISH_NNUE), see README, Engine.

import { parseArgs } from 'node:util';
import { loadFfishNode } from '../board/load-ffish-node.js';
import { createRulesOracle } from '../board/rules-oracle.js';
import { ALL_DETECTORS } from '../detectors/all-detectors.js';
import { createNativeTransport } from '../engine/native-transport.js';
import { UciEngine } from '../engine/uci-engine.js';
import { buildFactSheet } from '../fact-sheet/build-fact-sheet.js';

const USAGE = 'Usage: npm run analyze -- "<fen>" [--depth 14] [--multipv 5] [--movetime ms]';

/** Positive integer flag value, or undefined when the flag is absent. */
function positiveInt(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--${name} must be a positive integer, got "${value}"`);
  return parsed;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { depth: { type: 'string' }, multipv: { type: 'string' }, movetime: { type: 'string' } },
  });
  // An unquoted FEN arrives as several words; joining them accepts both forms.
  const fen = positionals.join(' ').trim();
  if (!fen) throw new Error(`Missing FEN. ${USAGE}`);
  const depth = positiveInt('depth', values.depth);
  const multipv = positiveInt('multipv', values.multipv);
  const movetime = positiveInt('movetime', values.movetime);
  if (!process.env.PIKAFISH_BIN) throw new Error('PIKAFISH_BIN is not set: point it at a native Pikafish binary');

  const started = performance.now();
  const oracle = createRulesOracle(await loadFfishNode());
  // Validate before starting the engine, so a bad FEN fails fast without spawning Pikafish.
  if (!oracle.isLegalFen(fen)) throw new Error(`Invalid xiangqi FEN: ${JSON.stringify(fen)}`);
  const engine = new UciEngine(createNativeTransport());
  try {
    const sheet = await buildFactSheet(fen, {
      oracle,
      engine,
      detectors: ALL_DETECTORS,
      ...(depth !== undefined ? { depth } : {}),
      ...(multipv !== undefined ? { multipv } : {}),
      ...(movetime !== undefined ? { movetime } : {}),
    });
    process.stdout.write(`${JSON.stringify(sheet, null, 2)}\n`);
    process.stderr.write(`fact sheet in ${Math.round(performance.now() - started)} ms (${sheet.facts.length} facts)\n`);
  } finally {
    engine.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
