// Printable labeling sheet: one position per page, board as inline SVG plus an empty label form.
// Deliberately takes only id, source, FEN: no engine or detector data can reach the sheet.

import { FILE_COUNT, RANK_COUNT, type Piece, type PieceKind } from '../board/board-types.js';
import { parseFen } from '../board/parse-fen.js';

export interface ResolvedPosition {
  id: string;
  source: string;
  fen: string;
}

const CELL = 52;
const MARGIN = 52;
const WIDTH = MARGIN * 2 + CELL * (FILE_COUNT - 1);
const HEIGHT = MARGIN * 2 + CELL * (RANK_COUNT - 1);

const CHARS: Readonly<Record<'red' | 'black', Readonly<Record<PieceKind, string>>>> = {
  red: { general: '帥', advisor: '仕', elephant: '相', horse: '傌', chariot: '俥', cannon: '炮', soldier: '兵' },
  black: { general: '將', advisor: '士', elephant: '象', horse: '馬', chariot: '車', cannon: '砲', soldier: '卒' },
};
const LETTERS: Readonly<Record<PieceKind, string>> = {
  general: 'K', advisor: 'A', elephant: 'B', horse: 'N', chariot: 'R', cannon: 'C', soldier: 'P',
};

const x = (file: number): number => MARGIN + file * CELL;
const y = (rank: number): number => MARGIN + (RANK_COUNT - 1 - rank) * CELL; // rank 9 at the top

function line(x1: number, y1: number, x2: number, y2: number): string {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
}

function pieceSvg(piece: Piece, file: number, rank: number): string {
  const color = piece.side === 'red' ? '#b00020' : '#111';
  const letter = piece.side === 'red' ? LETTERS[piece.kind] : LETTERS[piece.kind].toLowerCase();
  return `<g><circle cx="${x(file)}" cy="${y(rank)}" r="22" fill="#fdf3d8" stroke="${color}" stroke-width="2"/>` +
    `<text x="${x(file)}" y="${y(rank) + 3}" text-anchor="middle" font-size="24" fill="${color}">${CHARS[piece.side][piece.kind]}</text>` +
    `<text x="${x(file)}" y="${y(rank) + 17}" text-anchor="middle" font-size="9" fill="${color}">${letter}</text></g>`;
}

export function boardSvg(fen: string): string {
  const board = parseFen(fen);
  const parts: string[] = [];
  for (let r = 0; r < RANK_COUNT; r++) parts.push(line(x(0), y(r), x(8), y(r)));
  for (let f = 0; f < FILE_COUNT; f++) {
    if (f === 0 || f === 8) parts.push(line(x(f), y(9), x(f), y(0)));
    else {
      parts.push(line(x(f), y(9), x(f), y(5)), line(x(f), y(4), x(f), y(0)));  // river gap between ranks 4 and 5
    }
  }
  for (const [r0, r1] of [[0, 2], [7, 9]] as const) {
    parts.push(line(x(3), y(r0), x(5), y(r1)), line(x(5), y(r0), x(3), y(r1)));
  }
  const labels: string[] = [];
  for (let f = 0; f < FILE_COUNT; f++) {
    const name = 'abcdefghi'[f];
    labels.push(`<text x="${x(f)}" y="${y(9) - 32}" text-anchor="middle">${name}</text>`,
      `<text x="${x(f)}" y="${y(0) + 40}" text-anchor="middle">${name}</text>`);
  }
  for (let r = 0; r < RANK_COUNT; r++) {
    labels.push(`<text x="${x(0) - 36}" y="${y(r) + 4}" text-anchor="middle">${r}</text>`,
      `<text x="${x(8) + 36}" y="${y(r) + 4}" text-anchor="middle">${r}</text>`);
  }
  const river = `<text x="${WIDTH / 2}" y="${(y(5) + y(4)) / 2 + 8}" text-anchor="middle" font-size="22" fill="#789">楚 河　漢 界</text>`;
  const pieces = board.cells.flatMap((p, sq) => {
    if (!p) return [];
    const file = sq % FILE_COUNT;
    return [pieceSvg(p, file, (sq - file) / FILE_COUNT)];
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family="serif">` +
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="#fff"/><g stroke="#333" stroke-width="1.5">${parts.join('')}</g>` +
    `<g font-size="14" fill="#333">${labels.join('')}</g>${river}${pieces.join('')}</svg>`;
}

const FORM = `<ol class="form">
<li><b>Quân treo</b> (hanging): quân có thể bị ăn mà không có gì bảo vệ hoặc ăn xong bị lợi. Ghi dạng <code>N@g7</code>.<div class="box"></div></li>
<li><b>Pháo uy hiếp</b>: trực tiếp (đã có ngòi, ăn được ngay) hay tiềm ẩn (chưa có ngòi, 1 nước nữa mới thành). Ghi: pháo, mục tiêu, trực tiếp/tiềm ẩn.<div class="box"></div></li>
<li><b>Bị ghim</b>: quân mà nếu nhấc khỏi bàn thì tướng bên mình bị chiếu ngay. Gồm theo đường (xe, hoặc pháo khi quân này là quân thứ hai giữa pháo và tướng), lộ mặt tướng (tướng đối mặt), cản chân mã. Tính cả khi quân bị ghim vốn không có nước nào rời đường. Ghi: quân bị ghim, quân ghim, loại.<div class="box"></div></li>
<li><b>Cột mở / nửa mở</b>: cột mở = không có tốt nào. Nửa mở = chỉ có tốt của một bên. Ghi theo chữ cột a..i, nêu rõ nửa mở cho Đỏ hay Đen.<div class="box"></div></li>
<li><b>Điểm yếu cửu cung</b>: ô trong cung của mỗi bên dễ bị tấn công hoặc thiếu người giữ. Ghi ô, ví dụ <code>d9</code>.<div class="box"></div></li>
</ol>`;

const STYLE = `body{font-family:sans-serif;margin:0}.page{padding:12mm;page-break-after:always;break-after:page}
h2{margin:0 0 4px}.meta{margin:0 0 8px;color:#444}svg{display:block;margin:0 auto 8px}
.form{font-size:12px;margin:0;padding-left:18px}.form li{margin-bottom:6px}.box{height:34px;border:1px solid #999;margin-top:3px}
.note{font-size:11px;color:#555}@page{size:A4;margin:0}`;

export function renderLabelingSheet(positions: readonly ResolvedPosition[]): string {
  const pages = positions.map((p) => {
    const side = parseFen(p.fen).sideToMove === 'red' ? 'Đỏ đi (Red)' : 'Đen đi (Black)';
    return `<section class="page"><h2>${esc(p.id)}</h2><p class="meta">Nguồn: ${esc(p.source)} | Lượt: <b>${side}</b></p>` +
      `${boardSvg(p.fen)}<p class="note">Tự đánh nhãn từ bàn cờ, không xem kết quả của chương trình. Đỏ ở dưới (hàng 0), Đen ở trên (hàng 9). Bỏ trống mục nào không có.</p>${FORM}</section>`;
  });
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Labeling sheet</title><style>${STYLE}</style></head><body>${pages.join('\n')}</body></html>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}
