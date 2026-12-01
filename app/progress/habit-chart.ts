// Habits per week as an inline SVG stacked bar chart, no chart library: one bar per week, oldest on the left, one coloured segment per mistake reason. The legend is HTML under the chart, so its Vietnamese names wrap on a phone.

import { HABITS, type ReasonKind } from '../../src/coach/index.js';
import { h } from '../ui/dom.js';
import { el } from './rating-chart.js';
import type { WeekHabits } from './weekly-habits.js';

const WIDTH = 340;
const HEIGHT = 160;
const LEFT = 28;
const RIGHT = 8;
const TOP = 10;
const BOTTOM = 22;

/** Stacking order and colour class of each reason; the colours are in styles.css. */
const KINDS: readonly ReasonKind[] = ['allows_mate', 'missed_mate', 'ignored_threat', 'loses_material', 'fell_into_trap', 'missed_capture', 'ends_game', 'positional'];

const DAY_MONTH = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric' });
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The chart and its legend for `weeks` (newest first, as weeklyHabits returns them). Needs at least one week. */
export function habitChart(weeks: readonly WeekHabits[]): HTMLElement {
  const ordered = [...weeks].reverse();
  const totals = ordered.map((week) => week.counts.reduce((sum, c) => sum + c.count, 0));
  const top = Math.max(1, ...totals);
  const slot = (WIDTH - LEFT - RIGHT) / ordered.length;
  const barWidth = Math.min(32, slot * 0.6);
  const y = (value: number): number => TOP + (1 - value / top) * (HEIGHT - TOP - BOTTOM);

  const svg = el('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'habit-chart', role: 'img', 'data-testid': 'habit-chart', 'aria-label': `Biểu đồ số lỗi theo tuần, ${ordered.length} tuần` });
  for (const value of [0, top]) {
    svg.append(el('line', { x1: LEFT, x2: WIDTH - RIGHT, y1: y(value), y2: y(value), class: 'chart-grid' }));
    svg.append(el('text', { x: LEFT - 6, y: y(value), class: 'chart-label' }, String(value)));
  }
  ordered.forEach((week, i) => {
    const x = LEFT + i * slot + (slot - barWidth) / 2;
    let below = 0;
    for (const kind of KINDS) {
      const count = week.counts.find((c) => c.kind === kind)?.count ?? 0;
      if (!count) continue;
      const bar = el('rect', { x, y: y(below + count), width: barWidth, height: y(below) - y(below + count), class: `habit-bar habit-${kind}` });
      bar.append(el('title', {}, `${capitalized(HABITS[kind].name)}: ${count} lần`));
      svg.append(bar);
      below += count;
    }
    svg.append(el('text', { x: x + barWidth / 2, y: HEIGHT - 6, class: 'chart-label chart-label-x' }, DAY_MONTH.format(week.start)));
  });

  const present = KINDS.filter((kind) => weeks.some((week) => week.counts.some((c) => c.kind === kind)));
  const legend = h('ul', { class: 'habit-legend small' }, ...present.map((kind) => h('li', {}, h('span', { class: `habit-swatch habit-${kind}`, 'aria-hidden': 'true' }), capitalized(HABITS[kind].name))));
  return h('div', {}, svg, legend);
}
