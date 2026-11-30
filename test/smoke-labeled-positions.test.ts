// The smoke label set must stay loadable by the evaluation script: schema, FEN legality and the
// consistency checks the script runs before any engine work.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { createRulesOracle } from '../src/board/rules-oracle.js';
import { labelConsistencyErrors } from '../src/evaluation/compare-facts.js';
import { validateLabeledPositions, type LabeledPosition } from '../src/evaluation/label-types.js';

describe('data/smoke-labeled-positions.json', () => {
  it('passes validateLabeledPositions and the label consistency checks', async () => {
    const oracle = createRulesOracle(await loadFfishNode());
    const raw: unknown = JSON.parse(readFileSync(new URL('../data/smoke-labeled-positions.json', import.meta.url), 'utf8'));
    expect(validateLabeledPositions(raw, oracle)).toEqual({ ok: true, errors: [] });
    const positions = raw as LabeledPosition[];
    expect(positions.length).toBeGreaterThanOrEqual(6);
    expect(positions.flatMap(labelConsistencyErrors)).toEqual([]);
  });
});
