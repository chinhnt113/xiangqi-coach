// The fact sheet contract shared by detectors, the engine verdict step, the CLI and the evaluation script.
// A fact sheet is the only input a later explainer may use, so every field here must be computed, never guessed.
//
// Piece references use the form "<FEN letter>@<square>": uppercase for Red, lowercase for Black, square in
// Pikafish UCI notation (files a..i, ranks 0..9). Example: "C@e2" is a red cannon on e2, "n@g7" a black horse on g7.

import type { Board, Side } from '../board/board-types.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import type { EngineLine } from '../engine/uci-engine.js';

export type PieceRef = string;
export type FileLetter = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i';

/**
 * The engine's judgement of a static threat. `confirmed`: the capture is a good move for the attacker.
 * `refuted`: the capture loses compared with the best move; `line` is the best line, the reason it fails.
 * `unchecked`: no engine check ran (no engine, latent threat, or a position the null-move check cannot judge).
 */
export interface EngineVerdict {
  readonly status: 'confirmed' | 'refuted' | 'unchecked';
  /** Best line (UCI moves) behind a `refuted` or `confirmed` verdict. */
  readonly line?: readonly string[];
  /** Centipawns the capture loses against the attacker's best move; 0 when the capture is the best move. */
  readonly lossCp?: number;
  /** Short machine-readable reason for `unchecked`, e.g. "no-engine", "latent", "side-in-check". */
  readonly reason?: string;
}

/** A piece (not a general) attacked by the opponent that is undefended or attacked by a cheaper piece. */
export interface HangingPieceFact {
  readonly id: string;
  readonly type: 'hangingPiece';
  readonly piece: PieceRef;
  readonly side: Side;
  readonly attackers: readonly PieceRef[];
  readonly defenders: readonly PieceRef[];
  /** Value of the hanging piece (see material.ts). */
  readonly valueAtStake: number;
  readonly engine: EngineVerdict;
}

/**
 * A cannon threat. `direct`: exactly one screen between the cannon and an enemy piece, so it can capture now.
 * `latent`: two pieces between, one of them the cannon owner's piece that can move off the line (a discovered attack).
 */
export interface CannonThreatFact {
  readonly id: string;
  readonly type: 'cannonThreat';
  readonly kind: 'direct' | 'latent';
  readonly attacker: PieceRef;
  readonly target: PieceRef;
  /** The screen for `direct`; for `latent`, the piece that stays as the screen after the other one moves away. */
  readonly screen: PieceRef;
  /** Whose piece the screen is, from the cannon owner's point of view. */
  readonly screenOwner: 'own' | 'enemy';
  /** `latent` only: the cannon owner's piece that would move off the line to open the threat. */
  readonly movingPiece?: PieceRef;
  /** True when the target is the enemy general (a check for `direct`, a discovered check threat for `latent`). */
  readonly targetsGeneral: boolean;
  readonly engine: EngineVerdict;
}

/** An absolute pin: without the pinned piece on the board, `pinner` would attack its general. The piece may have no move off the line at all (a soldier on its own file still counts). */
export interface PinFact {
  readonly id: string;
  readonly type: 'pin';
  /** `line`: chariot or cannon along a file or rank. `flyingGeneral`: the generals would face each other. `horseLeg`: the pinned piece blocks a horse leg. */
  readonly kind: 'line' | 'flyingGeneral' | 'horseLeg';
  readonly pinned: PieceRef;
  readonly pinner: PieceRef;
  /** True when both pieces stand on file e. */
  readonly centralFile: boolean;
}

/** A file without soldiers of one or both sides. Closed files (soldiers of both sides) produce no fact. */
export interface OpenFileFact {
  readonly id: string;
  readonly type: 'openFile';
  readonly file: FileLetter;
  /** `open`: no soldiers at all. `semiOpenForRed`: no red soldier, at least one black. `semiOpenForBlack`: the reverse. */
  readonly status: 'open' | 'semiOpenForRed' | 'semiOpenForBlack';
  readonly chariots: readonly PieceRef[];
  /** `central` for file e, `rib` for files d and f. */
  readonly tags: readonly ('central' | 'rib')[];
}

/** One palace point with the counts that decide whether it is weak. */
export interface PalacePoint {
  readonly square: string;
  readonly attackers: number;
  readonly defenders: number;
}

/** Safety of one side's palace. */
export interface PalaceSafetyFact {
  readonly id: string;
  readonly type: 'palaceSafety';
  readonly side: Side;
  readonly general: PieceRef;
  readonly advisors: number;
  readonly elephants: number;
  readonly inCheck: boolean;
  /** All 9 palace points. */
  readonly points: readonly PalacePoint[];
  /** Palace points attacked by more enemy pieces than own pieces defend them (UCI square names). */
  readonly weakPoints: readonly string[];
  /** Enemy pieces whose attacks reach at least one palace point. */
  readonly attackersNearPalace: readonly PieceRef[];
}

export type Fact = HangingPieceFact | CannonThreatFact | PinFact | OpenFileFact | PalaceSafetyFact;
export type FactType = Fact['type'];

/** A fact before the builder assigns its id. */
export type DetectedFact = Fact extends infer F ? (F extends Fact ? Omit<F, 'id'> : never) : never;

/** Everything a detector may read. Detectors are static and synchronous; engine verdicts are added afterwards. */
export interface DetectorContext {
  readonly fen: string;
  readonly board: Board;
  readonly oracle: RulesOracle;
}

export type Detector = (ctx: DetectorContext) => DetectedFact[];

export interface FactSheet {
  readonly fen: string;
  readonly sideToMove: Side;
  readonly engine: {
    readonly depth: number;
    /** Evaluation of the best line from Red's point of view. */
    readonly evalRedPov: { readonly cp: number | null; readonly mate: number | null; readonly wdl: readonly [number, number, number] | null };
    /** MultiPV lines as the engine reported them (side to move's point of view). */
    readonly lines: readonly EngineLine[];
  } | null;
  readonly material: { readonly red: number; readonly black: number };
  readonly facts: readonly Fact[];
}
