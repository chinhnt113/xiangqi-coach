// Puzzle record shape, the shared vocabulary (mating patterns, themes) and a schema check used by the
// verifier and the data test. Legality of FENs and moves is checked separately with the rules oracle.

export type SourceKind = 'online' | 'composed' | 'generated';

export type PuzzleSource = {
  kind: SourceKind;
  name?: string;
  url?: string;
  license?: string;
  /** Mating pattern id from MATING_PATTERNS, for composed pattern puzzles. */
  pattern?: string;
};

export type Puzzle = {
  id: string;
  fen: string;
  /** UCI moves, ranks 0-9 from Red's back rank. Player move first, then alternating; ends on a player move. */
  solution: string[];
  themes: string[];
  difficulty: 1 | 2 | 3 | 4 | 5;
  rating: number;
  source: PuzzleSource;
  mate: boolean;
};

/** The nine basic mating patterns of Vietnamese beginner courses (sát cục cơ bản). */
export const MATING_PATTERNS = {
  'double-cannon': { vi: 'Trùng pháo', zh: '重炮', en: 'Double cannon', reference: 'https://zh.wikipedia.org/wiki/%E9%87%8D%E7%82%AE' },
  'crouching-horse': { vi: 'Ngọa tào mã', zh: '卧槽马', en: 'Horse in the palace corner', reference: 'https://zh.wikipedia.org/wiki/%E5%8D%A7%E6%A7%BD%E9%A9%AC' },
  'chariot-cannon': { vi: 'Xe pháo (Hải để lao nguyệt)', zh: '海底捞月', en: 'Chariot and cannon on the back rank', reference: 'https://webcotuong.com/sat-phap-co-tuong-hai-de-lao-nguyet/' },
  'iron-bolt': { vi: 'Thiết môn thuyên', zh: '铁门栓', en: 'Iron door bolt', reference: 'https://webcotuong.com/thiet-mon-thuyen-sat-phap-co-tuong/' },
  'two-chariots': { vi: 'Song xe thác', zh: '双车错', en: 'Two staggered chariots', reference: 'https://webcotuong.com/song-xe-thac-sat-phap-co-tuong/' },
  'horse-cannon': { vi: 'Mã hậu pháo', zh: '马后炮', en: 'Horse-backed cannon', reference: 'https://zh.wikipedia.org/wiki/%E9%A9%AC%E5%90%8E%E7%82%AE' },
  'facing-generals': { vi: 'Đối diện tiếu (Bạch kiểm tướng)', zh: '对面笑 / 白脸将', en: 'Facing generals', reference: 'https://webcotuong.com/doi-dien-tieu-sat-phap-co-tuong/' },
  'smothered-palace': { vi: 'Muộn cung', zh: '闷宫', en: 'Cannon mate in a smothered palace', reference: 'https://zh.wikibooks.org/wiki/%E4%B8%AD%E5%9C%8B%E8%B1%A1%E6%A3%8B/%E5%9F%BA%E6%9C%AC%E6%AE%BA%E6%B3%95%E5%88%97%E8%A1%A8' },
  'heart-piercing': { vi: 'Đại đao oan tâm (Đại đảm xuyên tâm)', zh: '大刀剜心 / 大胆穿心', en: 'Chariot sacrifice on the palace heart', reference: 'https://webcotuong.com/dai-dam-xuyen-tam-sat-phap-co-tuong/' },
} as const;

export type MatingPattern = keyof typeof MATING_PATTERNS;
export const MATING_PATTERN_IDS = Object.keys(MATING_PATTERNS) as MatingPattern[];

/** Tactical themes. Composed puzzles carry them by hand; the build adds the mechanical ones (mate, material, check, capture, discovered-check, fork). */
export const TACTICAL_THEMES = ['fork', 'pin', 'cannon-screen', 'discovered-check', 'remove-defender', 'trapped-piece', 'sacrifice', 'check', 'capture', 'quiet-move'] as const;
const RESULT_THEMES = ['mate', 'material', 'mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'mateIn5', 'mateIn6'] as const;

export const KNOWN_THEMES: ReadonlySet<string> = new Set<string>([...TACTICAL_THEMES, ...RESULT_THEMES, ...MATING_PATTERN_IDS]);

const UCI_MOVE = /^[a-i][0-9][a-i][0-9]$/;
const ID = /^[a-z0-9-]+$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isOptionalString = (v: unknown): boolean => v === undefined || (typeof v === 'string' && v.length > 0);

/** Schema errors of one record, prefixed with its id or index. Empty when valid. */
export function puzzleSchemaErrors(value: unknown, index: number): string[] {
  if (!isRecord(value)) return [`#${index}: not an object`];
  const where = typeof value.id === 'string' ? value.id : `#${index}`;
  const errors: string[] = [];
  const err = (message: string): void => void errors.push(`${where}: ${message}`);

  if (typeof value.id !== 'string' || !ID.test(value.id)) err('id must be lowercase letters, digits and dashes');
  if (typeof value.fen !== 'string' || value.fen.trim() !== value.fen || value.fen.length === 0) err('fen must be a trimmed non-empty string');
  const { solution, themes, source } = value;
  if (!Array.isArray(solution) || solution.length === 0 || solution.length % 2 === 0) err('solution must hold an odd number of moves (it ends on a player move)');
  else if (!solution.every((m) => typeof m === 'string' && UCI_MOVE.test(m))) err('solution moves must be UCI strings such as "h2e2"');
  if (!Array.isArray(themes) || themes.length === 0) err('themes must be a non-empty array');
  else for (const t of themes) if (typeof t !== 'string' || !KNOWN_THEMES.has(t)) err(`unknown theme ${JSON.stringify(t)}`);
  if (!Number.isInteger(value.difficulty) || (value.difficulty as number) < 1 || (value.difficulty as number) > 5) err('difficulty must be an integer 1..5');
  if (!Number.isInteger(value.rating) || (value.rating as number) < 800 || (value.rating as number) > 2000) err('rating must be an integer 800..2000');
  if (typeof value.mate !== 'boolean') err('mate must be a boolean');
  if (!isRecord(source)) err('source must be an object');
  else {
    if (source.kind !== 'online' && source.kind !== 'composed' && source.kind !== 'generated') err('source.kind must be online, composed or generated');
    for (const key of ['name', 'url', 'license', 'pattern'] as const) if (!isOptionalString(source[key])) err(`source.${key} must be a non-empty string when present`);
    if (source.kind === 'online' && (!source.name || !source.url || !source.license)) err('online puzzles need source.name, source.url and source.license');
    if (source.pattern !== undefined && !(MATING_PATTERN_IDS as string[]).includes(source.pattern as string)) err(`unknown pattern ${String(source.pattern)}`);
    if (source.pattern !== undefined && !(Array.isArray(themes) && themes.includes(source.pattern))) err('themes must include source.pattern');
  }
  return errors;
}
