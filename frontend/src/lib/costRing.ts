/** The ring that shows how the costs are split: its colors and its geometry. Contract: "The chart" in docs/decisions/0036-cost-calculator.md */
import type { CostGroup } from '@/lib/costs';
import type { SplitGroup } from '@/lib/costSplit';

/** One for each group, always the same. In this order, neighbours stay apart for color-blind readers too. */
export const COST_COLORS: Record<CostGroup, string> = {
  home: '#1d5fa8', food: '#eda100', transport: '#1baf7a', university: '#4a3aa7', other: '#e34948',
};

export interface Slice {
  id: CostGroup;
  /** Parts of the circle, clockwise from the top. */
  start: number;
  end: number;
}

export function ringOf(groups: Pick<SplitGroup, 'id' | 'share'>[]): Slice[] {
  let end = 0;
  return groups.filter(({ share }) => share > 0).map(({ id, share }) => {
    const start = end;
    end += share;
    return { id, start: start / 100, end: end / 100 };
  });
}

/** A slice without its share of the gap (a part of the circle), but never without a visible rest. A whole ring has no gap. */
export function drawnSlice({ start, end }: Slice, gap: number): { start: number; end: number } {
  const length = end - start;
  const side = length >= 1 ? 0 : Math.min(gap, length / 2) / 2;
  return { start: start + side, end: end - side };
}
