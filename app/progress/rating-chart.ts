// Rating over time as an inline SVG line chart, no chart library. Points are evenly spaced in update order (a burst of puzzles on one evening would otherwise stack up); circles mark Rated games, squares mark puzzles.

import type { RatingEntry } from '../storage/storage-schema.js';

const NS = 'http://www.w3.org/2000/svg';
const WIDTH = 340;
const HEIGHT = 180;
const LEFT = 40;
const RIGHT = 10;
const TOP = 10;
const BOTTOM = 20;
/** ponytail: the chart shows the last 300 updates; a zoomable range is the upgrade if players get past that. */
const MAX_POINTS = 300;

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The chart of `history` (oldest first). Needs at least one entry. */
export function ratingChart(history: readonly RatingEntry[]): SVGSVGElement {
  const entries = history.slice(-MAX_POINTS);
  const first = entries[0];
  const values = [first ? first.before.rating : 0, ...entries.map((e) => e.after.rating)];
  const low = Math.floor((Math.min(...values) - 10) / 50) * 50;
  const high = Math.max(low + 100, Math.ceil((Math.max(...values) + 10) / 50) * 50);
  const x = (i: number): number => LEFT + (values.length > 1 ? (i / (values.length - 1)) * (WIDTH - LEFT - RIGHT) : (WIDTH - LEFT - RIGHT) / 2);
  const y = (rating: number): number => TOP + ((high - rating) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const last = values[values.length - 1] ?? 0;

  const svg = el('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'rating-chart', role: 'img', 'data-testid': 'rating-chart', 'aria-label': `Biểu đồ điểm: từ ${Math.round(values[0] ?? 0)} đến ${Math.round(last)}` });
  const step = (high - low) / 4;
  for (let i = 0; i <= 4; i++) {
    const value = low + i * step;
    svg.append(el('line', { x1: LEFT, x2: WIDTH - RIGHT, y1: y(value), y2: y(value), class: 'chart-grid' }));
    svg.append(el('text', { x: LEFT - 6, y: y(value), class: 'chart-label' }, String(Math.round(value))));
  }
  svg.append(el('polyline', { points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' '), class: 'chart-line' }));
  svg.append(el('circle', { cx: x(0), cy: y(values[0] ?? 0), r: 3, class: 'chart-point point-start' }));
  entries.forEach((entry, i) => {
    const cx = x(i + 1);
    const cy = y(entry.after.rating);
    svg.append(entry.source === 'game' ? el('circle', { cx, cy, r: 4.5, class: 'chart-point point-game' }) : el('rect', { x: cx - 4, y: cy - 4, width: 8, height: 8, class: 'chart-point point-puzzle' }));
  });
  return svg;
}
