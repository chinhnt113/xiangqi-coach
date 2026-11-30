import { beforeAll, describe, expect, it } from 'vitest';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { detectOpenFiles } from '../../src/detectors/open-files.js';
import type { OpenFileFact } from '../../src/fact-sheet/fact-types.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

function openFiles(fen: string): Omit<OpenFileFact, 'id'>[] {
  expect(oracle.isLegalFen(fen), `illegal test FEN ${fen}`).toBe(true);
  return detectOpenFiles({ fen, board: parseFen(fen), oracle }).map((fact) => {
    if (fact.type !== 'openFile') throw new Error(`unexpected fact type ${fact.type}`);
    return fact;
  });
}

const open = (file: OpenFileFact['file'], chariots: string[] = []): Omit<OpenFileFact, 'id'> => ({
  type: 'openFile',
  file,
  status: 'open',
  chariots,
  tags: file === 'e' ? ['central'] : file === 'd' || file === 'f' ? ['rib'] : [],
});

describe('open files: positive positions', () => {
  it('start position: b, d, f and h are open, nothing else', () => {
    expect(openFiles(START)).toEqual([open('b'), open('d'), open('f'), open('h')]);
  });

  it('semi-open files for each side, with the chariot on the central file', () => {
    expect(openFiles('3k5/9/9/p3p4/9/9/2P6/4R4/9/4K4 w')).toEqual([
      { type: 'openFile', file: 'a', status: 'semiOpenForRed', chariots: [], tags: [] },
      open('b'),
      { type: 'openFile', file: 'c', status: 'semiOpenForBlack', chariots: [], tags: [] },
      open('d'),
      { type: 'openFile', file: 'e', status: 'semiOpenForRed', chariots: ['R@e2'], tags: ['central'] },
      open('f'),
      open('g'),
      open('h'),
      open('i'),
    ]);
  });

  it('lists chariots of both sides on an open file', () => {
    const facts = openFiles('1r1k5/9/9/9/9/9/9/9/9/1R2K4 w');
    expect(facts).toHaveLength(9);
    expect(facts.find((f) => f.file === 'b')).toEqual(open('b', ['R@b0', 'r@b9']));
  });

  it('tags the rib file holding a lone black chariot', () => {
    expect(openFiles('3k1r3/9/9/9/9/9/9/6n2/9/4K4 w').find((f) => f.file === 'f')).toEqual(open('f', ['r@f9']));
  });
});

describe('open files: negative positions', () => {
  it('closed files carrying chariots produce no fact (start position file a and i)', () => {
    const files = openFiles(START).map((f) => f.file);
    expect(files).not.toContain('a');
    expect(files).not.toContain('i');
  });

  it('files with soldiers of both sides produce no fact', () => {
    // Every file a, c, e, g, i holds one soldier of each side; b, d, f, h hold none.
    const fen = '3k5/9/9/p1p1p1p1p/9/9/P1P1P1P1P/9/9/4K4 w';
    expect(openFiles(fen).map((f) => f.file)).toEqual(['b', 'd', 'f', 'h']);
  });
});
