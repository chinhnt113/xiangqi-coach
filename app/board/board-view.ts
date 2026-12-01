// Shared SVG xiangqi board. Pages create one with createBoardView and drive it through the BoardView methods; the board never changes the game itself, it only reports the move the user tapped.
//
// Squares are UCI names ("e0"), the same as the coach notes' `squares`; they are only data attributes, never visible text.

import { fileOf, parseSquareName, rankOf, squareName, type PieceKind, type Side } from '../../src/board/board-types.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { PIECE_VI, SIDE_VI } from '../../src/coach/vietnamese-notation.js';

export interface BoardInteraction {
  /** Legal UCI moves of the side to move; only pieces with a move here can be selected. */
  readonly legalMoves: readonly string[];
  /** Called with a legal UCI move when the user taps a piece and then one of its destinations. */
  readonly onMove: (uci: string) => void;
}

export interface BoardView {
  readonly element: SVGSVGElement;
  /** Shows the position of a FEN (only the placement field is read). */
  setPosition(fen: string): void;
  /** True puts Black at the bottom. */
  setFlipped(flipped: boolean): void;
  /** Marks the from and to squares of the last move, or clears them. */
  setLastMove(uci: string | null): void;
  /** Square of a general in check, or null. */
  setCheck(square: string | null): void;
  /** Coach highlights. */
  setHighlights(squares: readonly string[]): void;
  /** Arrows for UCI moves, e.g. a hint. */
  setArrows(moves: readonly string[]): void;
  /** Enables tap-to-move, or disables it with null. Clears the selection. */
  setInteractive(interaction: BoardInteraction | null): void;
}

const GLYPHS: Readonly<Record<Side, Readonly<Record<PieceKind, string>>>> = {
  red: { general: '帥', advisor: '仕', elephant: '相', horse: '傌', chariot: '俥', cannon: '炮', soldier: '兵' },
  black: { general: '將', advisor: '士', elephant: '象', horse: '馬', chariot: '車', cannon: '砲', soldier: '卒' },
};

const NS = 'http://www.w3.org/2000/svg';
const CELL = 40;
const MARGIN = 34;
const WIDTH = 8 * CELL + 2 * MARGIN;
const HEIGHT = 9 * CELL + 2 * MARGIN;
const PIECE_R = 17.5;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Display column and row (0..8, 0..9 from the top) of a square. */
function cellOf(square: number, flipped: boolean): { col: number; row: number } {
  const file = fileOf(square);
  const rank = rankOf(square);
  return flipped ? { col: 8 - file, row: rank } : { col: file, row: 9 - rank };
}

const px = (col: number): number => MARGIN + col * CELL;

function drawGrid(layer: SVGGElement): void {
  layer.append(el('rect', { x: 2, y: 2, width: WIDTH - 4, height: HEIGHT - 4, rx: 10, class: 'board-wood' }));
  layer.append(el('rect', { x: MARGIN - 6, y: MARGIN - 6, width: 8 * CELL + 12, height: 9 * CELL + 12, class: 'board-frame' }));
  const lines = el('g', { class: 'board-lines' });
  for (let row = 0; row <= 9; row++) lines.append(el('line', { x1: px(0), y1: px(row), x2: px(8), y2: px(row) }));
  for (let col = 0; col <= 8; col++) {
    if (col === 0 || col === 8) {
      lines.append(el('line', { x1: px(col), y1: px(0), x2: px(col), y2: px(9) }));
    } else {
      lines.append(el('line', { x1: px(col), y1: px(0), x2: px(col), y2: px(4) }));
      lines.append(el('line', { x1: px(col), y1: px(5), x2: px(col), y2: px(9) }));
    }
  }
  // Palace diagonals.
  for (const [top, bottom] of [[0, 2], [7, 9]] as const) {
    lines.append(el('line', { x1: px(3), y1: px(top), x2: px(5), y2: px(bottom) }));
    lines.append(el('line', { x1: px(5), y1: px(top), x2: px(3), y2: px(bottom) }));
  }
  layer.append(lines);
  const riverY = (px(4) + px(5)) / 2;
  layer.append(el('text', { x: px(2), y: riverY, class: 'board-river' }, '楚 河'));
  layer.append(el('text', { x: px(6), y: riverY, class: 'board-river' }, '漢 界'));
  // File numbers, each side counting from its own right hand as Vietnamese notation does.
  for (let col = 0; col <= 8; col++) {
    layer.append(el('text', { x: px(col), y: HEIGHT - 9, class: 'board-file' }, String(9 - col)));
    layer.append(el('text', { x: px(col), y: 9, class: 'board-file' }, String(col + 1)));
  }
}

export function createBoardView(): BoardView {
  const svg = el('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'board', role: 'group', 'aria-label': 'Bàn cờ' });
  const grid = el('g');
  const marks = el('g', { class: 'board-marks' });
  const pieces = el('g', { class: 'board-pieces' });
  const arrows = el('g', { class: 'board-arrows' });
  const hits = el('g', { class: 'board-hits' });
  const defs = el('defs');
  const head = el('marker', { id: `arrowhead-${Math.random().toString(36).slice(2)}`, viewBox: '0 0 10 10', refX: 5, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
  head.append(el('path', { d: 'M0,0 L10,5 L0,10 z', class: 'board-arrowhead' }));
  defs.append(head);
  drawGrid(grid);
  svg.append(defs, grid, marks, pieces, arrows, hits);

  let cells: ReturnType<typeof parseFen>['cells'] = [];
  let flipped = false;
  let lastMove: string | null = null;
  let check: string | null = null;
  let highlights: readonly string[] = [];
  let arrowMoves: readonly string[] = [];
  let interaction: BoardInteraction | null = null;
  let selected: string | null = null;

  const center = (name: string): { x: number; y: number } => {
    const { col, row } = cellOf(parseSquareName(name), flipped);
    return { x: px(col), y: px(row) };
  };

  const render = (): void => {
    marks.replaceChildren();
    pieces.replaceChildren();
    arrows.replaceChildren();
    hits.replaceChildren();
    if (lastMove) {
      for (const name of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) {
        const { x, y } = center(name);
        marks.append(el('rect', { x: x - 19, y: y - 19, width: 38, height: 38, rx: 6, class: 'mark-last' }));
      }
    }
    for (const name of highlights) {
      const { x, y } = center(name);
      marks.append(el('circle', { cx: x, cy: y, r: 21, class: 'mark-coach' }));
    }
    if (check) {
      const { x, y } = center(check);
      marks.append(el('circle', { cx: x, cy: y, r: 22, class: 'mark-check' }));
    }
    if (selected) {
      const { x, y } = center(selected);
      marks.append(el('circle', { cx: x, cy: y, r: 21, class: 'mark-selected' }));
    }

    cells.forEach((piece, square) => {
      if (!piece) return;
      const { x, y } = center(squareName(square));
      const g = el('g', { class: `piece piece-${piece.side}` });
      g.append(el('circle', { cx: x, cy: y, r: PIECE_R, class: 'piece-body' }));
      g.append(el('circle', { cx: x, cy: y, r: PIECE_R - 3, class: 'piece-ring' }));
      g.append(el('text', { x, y, class: 'piece-glyph' }, GLYPHS[piece.side][piece.kind]));
      pieces.append(g);
    });

    const targets = selected && interaction ? interaction.legalMoves.filter((m) => m.startsWith(selected ?? '')).map((m) => m.slice(2, 4)) : [];
    for (const name of targets) {
      const { x, y } = center(name);
      const occupied = cells[parseSquareName(name)];
      marks.append(occupied ? el('circle', { cx: x, cy: y, r: 20, class: 'mark-target-capture' }) : el('circle', { cx: x, cy: y, r: 6, class: 'mark-target' }));
    }

    for (const move of arrowMoves) {
      const from = center(move.slice(0, 2));
      const to = center(move.slice(2, 4));
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const trim = 14 / length;
      arrows.append(
        el('line', {
          x1: from.x + (to.x - from.x) * trim,
          y1: from.y + (to.y - from.y) * trim,
          x2: to.x - (to.x - from.x) * trim,
          y2: to.y - (to.y - from.y) * trim,
          class: 'board-arrow',
          'marker-end': `url(#${head.id})`,
        }),
      );
    }

    if (!interaction) return;
    for (let square = 0; square < 90; square++) {
      const name = squareName(square);
      const { x, y } = center(name);
      const piece = cells[square];
      const attrs: Record<string, string | number> = { x: x - CELL / 2, y: y - CELL / 2, width: CELL, height: CELL, 'data-square': name, class: 'hit' };
      if (piece) attrs['aria-label'] = `${PIECE_VI[piece.kind]} ${SIDE_VI[piece.side]}`;
      hits.append(el('rect', attrs));
    }
  };

  const tap = (name: string): void => {
    if (!interaction) return;
    if (selected && interaction.legalMoves.includes(selected + name)) {
      const move = selected + name;
      selected = null;
      render();
      interaction.onMove(move);
      return;
    }
    selected = interaction.legalMoves.some((m) => m.startsWith(name)) && selected !== name ? name : null;
    render();
  };

  hits.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof Element) {
      const name = target.getAttribute('data-square');
      if (name) tap(name);
    }
  });

  return {
    element: svg,
    setPosition(fen) {
      cells = parseFen(fen).cells;
      selected = null;
      render();
    },
    setFlipped(value) {
      flipped = value;
      render();
    },
    setLastMove(uci) {
      lastMove = uci;
      render();
    },
    setCheck(square) {
      check = square;
      render();
    },
    setHighlights(squares) {
      highlights = squares;
      render();
    },
    setArrows(moves) {
      arrowMoves = moves;
      render();
    },
    setInteractive(value) {
      interaction = value;
      selected = null;
      render();
    },
  };
}
