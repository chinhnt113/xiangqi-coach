// Parses UCI `info` lines from Pikafish into typed search lines.
//
// Example input (MultiPV 3, UCI_ShowWDL true):
//   info depth 14 seldepth 18 multipv 1 score cp -27 wdl 11 917 72 nodes 128986 ... pv b7a7 b0c2 a9b9
// Scores are from the side to move's point of view, exactly as UCI reports them.

/** One principal variation as reported by a single `info` line. */
export type InfoLine = {
  depth: number;
  /** 1-based MultiPV rank. Defaults to 1 when the engine omits `multipv`. */
  multipv: number;
  scoreCp: number | null;
  mate: number | null;
  /** Win/draw/loss per mille for the side to move, or null when WDL output is off. */
  wdl: [number, number, number] | null;
  pv: string[];
};

function parseIntToken(token: string | undefined): number | null {
  if (token === undefined || !/^-?\d+$/.test(token)) return null;
  return Number.parseInt(token, 10);
}

/** Returns the parsed line, or null for anything that is not a complete, exact search result: non-info output, `info string`, `currmove` progress, lines without a score or pv, and aspiration-window lines marked `lowerbound` or `upperbound`, whose score is only a bound. */
export function parseInfoLine(line: string): InfoLine | null {
  const tokens = line.trim().split(/\s+/);
  if (tokens[0] !== 'info' || tokens[1] === 'string') return null;

  let depth: number | null = null;
  let multipv = 1;
  let scoreCp: number | null = null;
  let mate: number | null = null;
  let wdl: [number, number, number] | null = null;
  let pv: string[] = [];

  for (let i = 1; i < tokens.length; i++) {
    switch (tokens[i]) {
      case 'depth':
        depth = parseIntToken(tokens[++i]);
        break;
      case 'multipv':
        multipv = parseIntToken(tokens[++i]) ?? Number.NaN;
        break;
      case 'score': {
        const kind = tokens[++i];
        const value = parseIntToken(tokens[++i]);
        if (kind === 'cp') scoreCp = value;
        else if (kind === 'mate') mate = value;
        else return null;
        break;
      }
      case 'lowerbound':
      case 'upperbound':
        return null;
      case 'wdl': {
        const w = parseIntToken(tokens[i + 1]);
        const d = parseIntToken(tokens[i + 2]);
        const l = parseIntToken(tokens[i + 3]);
        if (w === null || d === null || l === null) return null;
        wdl = [w, d, l];
        i += 3;
        break;
      }
      case 'pv':
        // `pv` is always the last field; everything after it is the move list.
        pv = tokens.slice(i + 1);
        i = tokens.length;
        break;
    }
  }

  if (depth === null || !Number.isInteger(multipv) || multipv < 1) return null;
  if (scoreCp === null && mate === null) return null;
  if (pv.length === 0) return null;
  return { depth, multipv, scoreCp, mate, wdl, pv };
}

/** Records `info` into `table`, keyed by MultiPV rank, if it is at least as deep as what the table holds for that rank. Ties go to the newer line, so the final report Pikafish prints after `stop` replaces earlier lines of the same depth. */
export function recordDeepest(table: Map<number, InfoLine>, info: InfoLine): void {
  const current = table.get(info.multipv);
  if (current === undefined || info.depth >= current.depth) table.set(info.multipv, info);
}
