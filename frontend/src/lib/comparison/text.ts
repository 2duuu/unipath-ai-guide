/** Comparison data as words, shared by the page, the PDF and the Excel file. */
import type { Copy } from '@/i18n';
import { detailsText } from './programFacts';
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

/** Facts about a university, in the order shown. */
export const UNIVERSITY_FACTS = [
  'city', 'ownership', 'student_count', 'founded_year', 'teaching_languages', 'tuition_annual_eur',
];

/** The best first, then those without a rank. */
export const byRank = (programs: ComparisonProgram[]): ComparisonProgram[] =>
  [...programs].sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER));

/** Programs grouped by university, the one with the best match first. Each keeps its rank. */
export const byUniversity = (programs: ComparisonProgram[]): ComparisonProgram[] => {
  const ranked = byRank(programs);
  const order = [...new Set(ranked.map((program) => program.university_id))];
  return order.flatMap((id) => ranked.filter((program) => program.university_id === id));
};

/** A catalog or answer code as words. */
export const valueLabel = (copy: Copy, kind: string, value: string | number): string =>
  copy.comparison.values[kind]?.[String(value).toLowerCase()] ?? String(value);

export const isKnown = (fact?: ComparisonFact): boolean =>
  !!fact && fact.status !== 'unknown' && fact.value !== null;

/** A fact as text; "Unknown" if missing, never 0 or empty. */
export const factText = (copy: Copy, key: string, fact?: ComparisonFact): string => {
  if (!isKnown(fact)) return copy.comparison.unknown;
  if (key === 'founded_year') return String(fact.value);
  if (typeof fact.value === 'boolean') return fact.value ? copy.comparison.criteria.yes : copy.comparison.criteria.no;
  if (typeof fact.value === 'object') return detailsText(copy, key, fact.value);
  return typeof fact.value === 'number' ? copy.format.number(fact.value) : valueLabel(copy, key, fact.value);
};

export const statusText = (copy: Copy, fact?: ComparisonFact): string => {
  if (!isKnown(fact)) return copy.comparison.unknown;
  const { verified, ourReading, notVerified, criteria } = copy.comparison;
  return { verified, our_reading: ourReading, not_verified: notVerified, sample: criteria.invented }[fact.status as Exclude<ComparisonFact['status'], 'unknown'>];
};

/** Each code has at most one parameter: a field, a study style or a number of courses. */
export const pointText = (copy: Copy, { code, params }: ComparisonPoint): string => {
  const [detail] = Object.entries(params).map(([key, value]) => valueLabel(copy, key, value));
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

/** Score parts with a note, together by reason: "No answer from you: Course interest, Budget". */
export const careTexts = (copy: Copy, components: ComparisonComponent[]): string[] =>
  Object.entries(copy.comparison.shortNotes).flatMap(([note, reason]) => {
    const names = components.filter((component) => component.note === note).map((component) => componentName(copy, component));
    return names.length ? [`${reason}: ${names.join(', ')}`] : [];
  });

/** How far a program is from the best match, in whole points. */
export const closenessText = (copy: Copy, program: ComparisonProgram, bestScore: number): string => {
  const { best, under1, below } = copy.comparison.closeness;
  if (program.rank === 1) return best;
  const gap = bestScore - program.match_score;
  return gap < 1 ? under1 : below(Math.round(gap));
};
