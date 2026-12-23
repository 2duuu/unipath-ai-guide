/** Comparison data as words, shared by the page, the PDF and the Excel file. */
import type { Copy } from '@/i18n';
import type { ComparisonComponent, ComparisonFact, ComparisonPoint, ComparisonProgram } from '@/types/quiz';

export const FACTS = [
  'city',
  'degree_level',
  'duration_years',
  'teaching_language',
  'tuition_annual_eur',
  'accommodation_monthly_eur',
  'faculty',
  'ownership',
  'university_type',
  'theory_practice_balance',
];

const label = (copy: Copy, kind: string, value: string | number): string =>
  copy.comparison.values[kind]?.[String(value).toLowerCase()] ?? String(value);

export const isKnown = (fact?: ComparisonFact): boolean =>
  !!fact && fact.status !== 'unknown' && fact.value !== null;

/** A fact as text; "Unknown" if missing, never 0 or empty. */
export const factText = (copy: Copy, key: string, fact?: ComparisonFact): string => {
  if (!isKnown(fact)) return copy.comparison.unknown;
  return typeof fact.value === 'number' ? copy.format.number(fact.value) : label(copy, key, fact.value);
};

export const statusText = (copy: Copy, fact?: ComparisonFact): string => {
  if (!isKnown(fact)) return copy.comparison.unknown;
  return fact.status === 'verified' ? copy.comparison.verified : copy.comparison.notVerified;
};

/** Each code has at most one parameter: a field, a study style or a number of courses. */
export const pointText = (copy: Copy, { code, params }: ComparisonPoint): string => {
  const [detail] = Object.entries(params).map(([key, value]) => label(copy, key, value));
  return copy.comparison.points[code]?.(detail) ?? '';
};

export const pointTexts = (copy: Copy, points: ComparisonPoint[]): string[] =>
  points.map((point) => pointText(copy, point)).filter(Boolean);

export const componentName = (copy: Copy, { id }: ComparisonComponent): string =>
  copy.comparison.components[id] ?? id;

export const componentScore = (copy: Copy, { status, points, max_points }: ComparisonComponent): string =>
  status === 'not_scored'
    ? copy.comparison.notScored
    : copy.comparison.outOf(copy.format.decimal(points), max_points);

export const noteText = (copy: Copy, { note }: ComparisonComponent): string =>
  (note && copy.comparison.notes[note]) || '';

/** How far a program is from the best match, in whole points. */
export const closenessText = (copy: Copy, program: ComparisonProgram, bestScore: number): string => {
  const { best, under1, below } = copy.comparison.closeness;
  if (program.rank === 1) return best;
  const gap = bestScore - program.match_score;
  return gap < 1 ? under1 : below(Math.round(gap));
};
