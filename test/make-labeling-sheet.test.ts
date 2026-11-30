import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { renderLabelingSheet } from '../src/evaluation/labeling-sheet-html.js';
import { validateLabeledPositions } from '../src/evaluation/label-types.js';
import { emptyTemplate, resolvePositions, START_FEN } from '../scripts/make-labeling-sheet.js';

let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

const example = () => JSON.parse(readFileSync('data/positions-to-label.example.json', 'utf8')) as unknown;

describe('make-labeling-sheet', () => {
  it('resolves moves + ply through the oracle', () => {
    const [p] = resolvePositions([{ id: 'a', source: 'own-game', moves: ['h2e2', 'h9g7', 'h0g2'], ply: 2 }], oracle);
    expect(p?.fen).toBe(oracle.playMoves(START_FEN, ['h2e2', 'h9g7']));
  });

  it('names the id for illegal moves, FENs and bad ply', () => {
    expect(() => resolvePositions([{ id: 'bad1', source: 'own-game', moves: ['a0a5'], ply: 1 }], oracle)).toThrow(/bad1/);
    expect(() => resolvePositions([{ id: 'bad2', source: 'composed', fen: 'xx' }], oracle)).toThrow(/bad2/);
    expect(() => resolvePositions([{ id: 'bad3', source: 'composed', moves: [], ply: 2 }], oracle)).toThrow(/bad3/);
  });

  it('renders one page and one board per entry, with no engine data', () => {
    const html = renderLabelingSheet(resolvePositions(example(), oracle));
    expect(html.match(/<section class="page">/g)).toHaveLength(3);
    expect(html.match(/<svg /g)).toHaveLength(3);
    expect(html).not.toMatch(/eval|score|depth/i);
  });

  it('produces a template that passes the validator', () => {
    const template = emptyTemplate(resolvePositions(example(), oracle));
    expect(validateLabeledPositions(template, oracle).ok).toBe(true);
  });
});
