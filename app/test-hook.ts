// Hooks for scripts/check-app-headless.mjs, installed only when the URL has ?test. The check still plays through the board's tap targets; the hook only reports the game and puzzle state and suggests moves so a full game ends quickly.

import { whenEngineReady } from './engine/engine-service.js';
import { activeSession } from './play/play-session.js';
import { activePuzzleRun } from './puzzles/puzzle-solver-view.js';

declare global {
  interface Window {
    xqTest?: {
      state(): { phase: string; side: string; sideToMove: string; plies: number; result: string; feedback: string | null } | null;
      suggest(kind: 'best' | 'worst'): Promise<string>;
      puzzle(): { phase: string; expected: string | null; legalMoves: readonly string[] } | null;
    };
  }
}

export function installTestHook(): void {
  window.xqTest = {
    state() {
      const session = activeSession();
      if (!session) return null;
      return {
        phase: session.phase,
        side: session.side,
        sideToMove: session.game.sideToMove,
        plies: session.game.plies.length,
        result: session.game.status.result,
        feedback: session.feedback?.kind ?? null,
      };
    },
    /** A strong move (depth 8) or the engine's worst move (MultiPV over every legal move), for the side to move. */
    async suggest(kind) {
      const session = activeSession();
      if (!session) throw new Error('No game');
      const { engine } = await whenEngineReady();
      const result = await engine.analyse(session.game.fen, kind === 'best' ? { depth: 8, multipv: 1 } : { depth: 4, multipv: 128 });
      const line = kind === 'best' ? result.lines[0] : result.lines[result.lines.length - 1];
      if (!line?.move) throw new Error('No engine move');
      return line.move;
    },
    /** The puzzle on screen: its phase, the solution move due and the legal moves, so the check can tap one right and one wrong move. */
    puzzle() {
      const run = activePuzzleRun();
      if (!run) return null;
      return { phase: run.phase, expected: run.puzzle.solution[run.step] ?? null, legalMoves: run.game.legalMoves };
    },
  };
}
