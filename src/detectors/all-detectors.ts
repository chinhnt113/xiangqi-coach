// Every detector the fact sheet runs, in fact-id order. A new detector is one more file and one more entry here.

import type { Detector } from '../fact-sheet/fact-types.js';
import { detectHangingPieces } from './hanging-pieces.js';
import { detectCannonScreenThreats } from './cannon-screen-threats.js';
import { detectLinePins } from './line-pins.js';
import { detectOpenFiles } from './open-files.js';
import { detectPalaceSafety } from './palace-safety.js';

export const ALL_DETECTORS: readonly Detector[] = [
  detectHangingPieces,
  detectCannonScreenThreats,
  detectLinePins,
  detectOpenFiles,
  detectPalaceSafety,
];
