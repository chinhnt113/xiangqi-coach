// A real UciEngine over a fake transport whose search results come from a script, so coach tests run the whole pipeline (fact sheet, engine verdicts, coach sheet, review) without Pikafish.
//
// Each scripted position lists root moves with a score from the side to move's point of view. A search of that position returns those moves, best first, up to MultiPV. A search of the position after one of those moves returns the same line turned around, which is what the verdict step and the review do for a move outside MultiPV. Any other position answers with its first legal move at 0 cp.
import { expect } from 'vitest';
import type { RulesOracle } from '../../src/board/rules-oracle.js';
import type { CoachNote } from '../../src/coach/coach-note.js';
import { UciEngine } from '../../src/engine/uci-engine.js';
import type { UciTransport } from '../../src/engine/uci-transport.js';

type Wdl = [number, number, number];
export type ScriptedScore = number | { cp?: number; mate?: number; wdl?: Wdl; pv?: string[] };
export interface ScriptedPosition {
  readonly fen: string;
  readonly moves: Readonly<Record<string, ScriptedScore>>;
}

interface Line {
  move: string;
  cp: number | null;
  mate: number | null;
  wdl: Wdl | null;
  pv: string[];
}

const key = (fen: string): string => fen.trim().split(/\s+/).slice(0, 2).join(' ');
const value = (line: Line): number => (line.mate !== null ? Math.sign(line.mate) * (100_000 - Math.abs(line.mate)) : (line.cp ?? 0));

function lineOf(move: string, score: ScriptedScore): Line {
  const s = typeof score === 'number' ? { cp: score } : score;
  return { move, cp: s.mate === undefined ? (s.cp ?? 0) : null, mate: s.mate ?? null, wdl: s.wdl ?? null, pv: s.pv ?? [move] };
}

export function scriptedEngine(oracle: RulesOracle, positions: readonly ScriptedPosition[]): UciEngine {
  const roots = new Map<string, Line[]>();
  const replies = new Map<string, Line>();
  for (const position of positions) {
    const lines = Object.entries(position.moves).map(([move, score]) => lineOf(move, score));
    roots.set(key(position.fen), [...lines].sort((a, b) => value(b) - value(a)));
    for (const line of lines) {
      const after = oracle.playMoves(position.fen, [line.move]);
      const pv = line.pv.slice(1);
      const reply = pv[0] ?? oracle.legalMoves(after)[0];
      if (reply === undefined) continue; // no legal reply: the engine prints no line
      replies.set(key(after), {
        move: reply,
        cp: line.cp === null ? null : -line.cp,
        mate: line.mate === null ? null : -line.mate,
        wdl: line.wdl ? [line.wdl[2], line.wdl[1], line.wdl[0]] : null,
        pv: pv.length ? pv : [reply],
      });
    }
  }

  const search = (fen: string, multipv: number): Line[] => {
    const root = roots.get(key(fen));
    if (root) return root.slice(0, multipv);
    const reply = replies.get(key(fen));
    if (reply) return [reply];
    const first = oracle.legalMoves(fen)[0];
    return first ? [{ move: first, cp: 0, mate: null, wdl: [0, 1000, 0], pv: [first] }] : [];
  };

  let emit: (line: string) => void = () => {};
  let fen = '';
  let multipv = 1;
  const say = (line: string): void => queueMicrotask(() => emit(line));
  const transport: UciTransport = {
    send(command) {
      if (command === 'uci') say('uciok');
      else if (command === 'isready') say('readyok');
      else if (command.startsWith('setoption name MultiPV value ')) multipv = Number(command.split(' ').pop());
      else if (command.startsWith('position fen ')) fen = command.slice('position fen '.length);
      else if (command.startsWith('go')) {
        const depth = Number(/depth (\d+)/.exec(command)?.[1] ?? 1);
        search(fen, multipv).forEach((line, i) => {
          const score = line.mate !== null ? `mate ${line.mate}` : `cp ${line.cp}`;
          const wdl = line.wdl ? ` wdl ${line.wdl.join(' ')}` : '';
          say(`info depth ${depth} seldepth ${depth} multipv ${i + 1} score ${score}${wdl} nodes 1 nps 1 time 1 pv ${line.pv.join(' ')}`);
        });
        say(`bestmove ${search(fen, 1)[0]?.move ?? '(none)'}`);
      }
    },
    onLine: (cb) => void (emit = cb),
    onError: () => {},
    close: () => {},
  };
  return new UciEngine(transport);
}

/** Notes keep coordinates, FEN and UCI out of the text, and highlight only valid squares. */
export function expectCleanNotes(notes: readonly CoachNote[]): void {
  for (const n of notes) {
    expect(n.text, n.topic).not.toMatch(/[a-i][0-9]/);
    expect(n.text, n.topic).not.toMatch(/\//);
    for (const square of n.squares) expect(square, n.topic).toMatch(/^[a-i][0-9]$/);
    expect(new Set(n.squares).size).toBe(n.squares.length);
  }
}
