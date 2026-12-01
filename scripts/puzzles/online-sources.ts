// Openly licensed puzzle collections, fetched from pinned commits so a rebuild sees the same bytes.
// Licensing review of every source checked, accepted or rejected: data/puzzles/SOURCES.md.

import type { PuzzleSource } from './puzzle-types.js';

export type OnlineCandidate = { key: string; fen: string; maxPlayerMoves: number; source: PuzzleSource };

const CHESS_TRAIN_COMMIT = '43cde5c6470736a48678f6f873c8268b2f0d6ba2';
const CHESS_TRAIN_FILES = ['tactics.json', 'tactics-extra.json'];
const XIANGQIBENCH_COMMIT = '59ae55ae103273f57d7f6c460a769a1add8c4cf7';

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return response.text();
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || v.length === 0) throw new Error(`expected a string for ${what}, got ${JSON.stringify(v)}`);
  return v;
};

/** chess-train (棋练): mate-in-1 positions, original ones under CC0 and final positions of public-domain Ming/Qing manuals. */
async function chessTrain(): Promise<OnlineCandidate[]> {
  const out: OnlineCandidate[] = [];
  for (const file of CHESS_TRAIN_FILES) {
    const path = `packages/content/src/data/${file}`;
    const raw: unknown = JSON.parse(await fetchText(`https://raw.githubusercontent.com/chuccp/chess-train/${CHESS_TRAIN_COMMIT}/${path}`));
    if (!Array.isArray(raw)) throw new Error(`chess-train ${file}: expected an array`);
    for (const record of raw) {
      if (!isRecord(record) || !isRecord(record.source)) throw new Error(`chess-train ${file}: malformed record`);
      const id = str(record.id, 'chess-train id');
      const license = str(record.source.license, `${id} license`);
      const work = str(record.source.name, `${id} source name`);
      out.push({
        key: `chess-train-${id.replace(/^tactic-/, '')}`,
        fen: str(record.fen, `${id} fen`),
        maxPlayerMoves: 1,
        source: {
          kind: 'online',
          name: `chess-train (棋练) ${id}: ${work}`,
          url: `https://github.com/chuccp/chess-train/blob/${CHESS_TRAIN_COMMIT}/${path}`,
          license: license === 'CC0-1.0' ? 'CC0-1.0' : 'Public domain (classical manual position), compiled under CC0-1.0',
        },
      });
    }
  }
  return out;
}

/** XiangqiBench: composed endgames of Shi Qing Ya Qu (1570) and Jianghu collections, repository under MIT. */
async function xiangqiBench(): Promise<OnlineCandidate[]> {
  const path = 'src/xiangqibench/data/cases.jsonl';
  const text = await fetchText(`https://raw.githubusercontent.com/floatai/xiangqibench/${XIANGQIBENCH_COMMIT}/${path}`);
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line): OnlineCandidate => {
      const record: unknown = JSON.parse(line);
      if (!isRecord(record)) throw new Error('xiangqibench: malformed line');
      const id = str(record.id, 'xiangqibench id');
      return {
        key: `xiangqibench-${id.replace(/^xq_/, '').replace(/_/g, '-')}`,
        fen: str(record.fen, `${id} fen`),
        maxPlayerMoves: 6,
        source: {
          kind: 'online',
          name: `XiangqiBench ${id}: ${str(record.name, `${id} name`)}`,
          url: `https://github.com/floatai/xiangqibench/blob/${XIANGQIBENCH_COMMIT}/${path}`,
          license: 'MIT (positions from public-domain classical manuals)',
        },
      };
    });
}

export async function fetchOnlineCandidates(): Promise<{ chessTrain: OnlineCandidate[]; xiangqiBench: OnlineCandidate[] }> {
  return { chessTrain: await chessTrain(), xiangqiBench: await xiangqiBench() };
}
