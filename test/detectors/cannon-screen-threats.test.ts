// Cannon screen threat detector on hand-built positions with known answers. Every FEN is first checked
// against the ffish rules oracle so a typo cannot silently turn into a different position.

import { beforeAll, describe, expect, it } from 'vitest';
import { parseFen } from '../../src/board/parse-fen.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { detectCannonScreenThreats } from '../../src/detectors/cannon-screen-threats.js';
import type { CannonThreatFact, DetectedFact } from '../../src/fact-sheet/fact-types.js';

type Expected = Omit<CannonThreatFact, 'id'>;
const ENGINE = { status: 'unchecked', reason: 'pending' } as const;

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

function detect(fen: string): DetectedFact[] {
  expect(oracle.isLegalFen(fen), `illegal test FEN ${fen}`).toBe(true);
  const facts = detectCannonScreenThreats({ fen, board: parseFen(fen), oracle });
  return [...facts].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function sorted(facts: Expected[]): Expected[] {
  return [...facts].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function direct(attacker: string, target: string, screen: string, screenOwner: 'own' | 'enemy', targetsGeneral = false): Expected {
  return { type: 'cannonThreat', kind: 'direct', attacker, target, screen, screenOwner, targetsGeneral, engine: ENGINE };
}

function latent(
  attacker: string,
  target: string,
  screen: string,
  screenOwner: 'own' | 'enemy',
  movingPiece: string,
  targetsGeneral = false,
): Expected {
  return { type: 'cannonThreat', kind: 'latent', attacker, target, screen, screenOwner, movingPiece, targetsGeneral, engine: ENGINE };
}

describe('detectCannonScreenThreats: threats found', () => {
  it('the start position: each cannon hits the opposing horse over the opposing cannon', () => {
    expect(detect('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w')).toEqual(sorted([
      direct('C@b2', 'n@b9', 'c@b7', 'enemy'),
      direct('C@h2', 'n@h9', 'c@h7', 'enemy'),
      direct('c@b7', 'N@b0', 'C@b2', 'enemy'),
      direct('c@h7', 'N@h0', 'C@h2', 'enemy'),
    ]));
  });

  it('the central cannon h2e2 hits the centre soldier e6 over the own soldier e3', () => {
    // Cannon h7 lost its target when the h2 cannon left; the e-file has no latent threat because
    // the soldier e3 cannot leave the file.
    expect(detect('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b')).toEqual(sorted([
      direct('C@b2', 'n@b9', 'c@b7', 'enemy'),
      direct('C@e2', 'p@e6', 'P@e3', 'own'),
      direct('c@b7', 'N@b0', 'C@b2', 'enemy'),
    ]));
  });

  it('a direct check on the general', () => {
    expect(detect('4k4/4a4/9/9/4C4/9/9/9/9/3K5 b')).toEqual([direct('C@e5', 'k@e9', 'a@e8', 'enemy', true)]);
  });

  it('a latent check: the own horse e4 can move away and leave the soldier e6 as the screen', () => {
    expect(detect('4k4/9/9/4p4/9/4N4/9/4C4/9/3K5 w')).toEqual(sorted([
      direct('C@e2', 'p@e6', 'N@e4', 'own'),
      latent('C@e2', 'k@e9', 'p@e6', 'enemy', 'N@e4', true),
    ]));
  });

  it('one latent fact per moving piece when both pieces between are movable own pieces', () => {
    expect(detect('5k3/4r4/9/9/4R4/4N4/9/4C4/9/3K5 w')).toEqual(sorted([
      latent('C@e2', 'r@e8', 'R@e5', 'own', 'N@e4'),
      latent('C@e2', 'r@e8', 'N@e4', 'own', 'R@e5'),
    ]));
  });

  it('a pinned own piece is not a moving piece; the side not to move still gets its latent threat', () => {
    // Red horse e2 is pinned by the chariot e8, so cannon a2 has no latent threat on i2.
    // Black soldier g2 can step to g1 (judged with Black to move), opening cannon i2 on the cannon a2.
    expect(detect('5k3/4r4/9/9/9/9/9/C3N1p1c/9/4K4 w')).toEqual(sorted([
      direct('C@a2', 'p@g2', 'N@e2', 'own'),
      direct('c@i2', 'N@e2', 'p@g2', 'own'),
      latent('c@i2', 'C@a2', 'N@e2', 'enemy', 'p@g2'),
    ]));
  });
});

describe('detectCannonScreenThreats: nothing found', () => {
  it('no screen: a cannon facing an enemy chariot directly', () => {
    expect(detect('5k3/9/4r4/9/9/9/9/4C4/9/3K5 w')).toEqual([]);
  });

  it('two pieces between and neither is a movable own piece', () => {
    // Between cannon e1 and horse e6: the black soldier e2 and the red soldier e3, which can only advance on the file.
    expect(detect('5k3/9/9/4n4/9/9/4P4/4p4/4C4/3K5 w')).toEqual([]);
  });

  it('a pinned cannon has no direct threat off its line', () => {
    // Cannon e3 is pinned to the general e0 by the chariot e9, so it cannot take the horse i3 over the soldier g3.
    expect(detect('3kr4/9/9/9/9/9/4C1P1n/9/9/4K4 w')).toEqual([]);
  });

  it('the piece behind the screen is an own piece', () => {
    // Cannon e2, screen e4 (black soldier), then the red chariot e7: no enemy target on the line.
    expect(detect('5k3/9/4R4/9/9/4p4/9/4C4/9/3K5 w')).toEqual([]);
  });
});
