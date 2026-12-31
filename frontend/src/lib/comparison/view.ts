/**
 * What the page, the PDF and the Excel file say about a comparison. The full quiz's versions differ here only.
 * Contracts: docs/contracts.md (schema version 1) and docs/decisions/0019-quiz-v2-comparison.md (2)
 */
import type { Copy } from '@/i18n';
import { sortParts } from '@/lib/criteriaQuiz';
import type { ComparisonData, ComparisonProgram } from '@/types/quiz';
import { DEADLINES } from './programFacts';
import { careTexts, closenessText, componentName, componentScore, FACTS, isKnown, noteText, pointTexts } from './text';

/** A part of the index. */
export interface Part {
  id: string;
  name: string;
  /** "5.6 / 8", or why there are no points. */
  score: string;
  /** Only a scored part compares a real answer with real data. `neutral` is version 1's middle value. */
  status: 'scored' | 'neutral' | 'none';
  /** The points are in a higher package. */
  isLocked: boolean;
  /** null without points. */
  points: number | null;
  max: number | null;
  note: string;
}

export interface List { title: string; items: string[] }

export interface View {
  isCriteria: boolean;
  /** All points, three programs and the files. */
  isFull: boolean;
  scoreMeaning: string;
  facts: string[];
  /** Those with their own column in the Excel file. */
  factColumns: string[];
  /** The index and the place as text. */
  index: (program: ComparisonProgram) => string;
  place: (program: ComparisonProgram) => string;
  closeness: (program: ComparisonProgram) => string;
  coverage: (program: ComparisonProgram) => string;
  parts: (program: ComparisonProgram) => Part[];
  /** What fits and what does not, and in version 2 what is unknown. */
  lists: (program: ComparisonProgram) => List[];
  /** What to be careful about. */
  care: (program: ComparisonProgram) => List;
  /** On a program with invented values. */
  tag: (program: ComparisonProgram) => string;
  /** On the page and in the files, if a program has invented values. */
  pageNotice: string;
  fileNotice: string;
  excelHint: string;
  /** Explanations below the facts, on the PDF's first page and in the Excel file. */
  pageNotes: string[];
  pdfNotes: string[];
  excelNotes: string[];
}

const wholeIndex = (program: ComparisonProgram) => program.match_score.toFixed(0);

function firstVersion(copy: Copy, data: ComparisonData): View {
  const c = copy.comparison;
  return {
    isCriteria: false,
    isFull: data.access !== 'basic',
    scoreMeaning: c.scoreMeaning,
    facts: FACTS,
    factColumns: [
      'faculty', 'city', 'degree_level', 'duration_years', 'teaching_language', 'tuition_annual_eur',
      'accommodation_monthly_eur', 'university_type', 'ownership',
    ],
    index: wholeIndex,
    place: ({ rank }) => c.rank(rank, data.total),
    closeness: (program) => closenessText(copy, program, data.programs[0].match_score),
    coverage: () => '',
    parts: ({ components }) => components.map((component) => ({
      id: component.id,
      name: componentName(copy, component),
      score: component.locked ? '' : componentScore(copy, component),
      isLocked: component.locked === true,
      status: component.status === 'scored' || component.status === 'neutral' ? component.status : 'none',
      points: component.status === 'not_scored' ? null : component.points,
      max: component.max_points,
      note: noteText(copy, component),
    })),
    lists: ({ strengths, weaknesses }) => [
      { title: c.strengths, items: pointTexts(copy, strengths) },
      { title: c.weaknesses, items: pointTexts(copy, weaknesses) },
    ],
    care: ({ components }) => ({ title: c.excel.care, items: careTexts(copy, components) }),
    tag: () => '',
    pageNotice: '',
    fileNotice: '',
    excelHint: c.exports.excelHint(data.total),
    pageNotes: [c.factsNote, c.about.unknown, c.rounded],
    pdfNotes: [c.about.unknown, c.about.unverified, c.about.points, c.rounded],
    excelNotes: [
      c.about.ranking(data.total), c.about.unknown, c.about.unverified, c.about.points, c.about.colors, c.about.otherColors,
      c.about.gold, c.rounded,
    ],
  };
}

function criteriaVersion(copy: Copy, data: ComparisonData): View {
  const c = copy.comparison;
  const own = c.criteria;
  const texts = copy.quiz.v2;
  const number = (value: number) => value.toLocaleString(copy.meta.locale, { maximumFractionDigits: 1 });
  const asked = new Set(data.programs.flatMap(({ components }) =>
    components.filter(({ status }) => status !== 'not_asked').map(({ id }) => id)));
  const hasDeadline = data.programs.some(({ facts }) => isKnown(facts[DEADLINES]));
  const hasSample = data.programs.some((program) => program.sample_data);
  return {
    isCriteria: true,
    isFull: data.access !== 'basic',
    scoreMeaning: own.scoreMeaning,
    facts: CRITERIA_FACTS,
    factColumns: CRITERIA_FACTS,
    index: (program) => (program.match_score === null ? own.noScore : wholeIndex(program)),
    place: ({ rank }) => (rank === null ? own.notRanked : c.rank(rank, data.total)),
    closeness: (program) => {
      if (program.rank !== null) return closenessText(copy, program, data.programs[0].match_score);
      // Without answers there is nothing to score. The program's data is not the reason.
      return program.coverage.answered ? own.tooLittle : '';
    },
    coverage: ({ coverage: { known, answered } }) => (answered ? texts.coverage(known, answered) : texts.coverageNone),
    parts: ({ components }) => components.filter(({ id }) => asked.has(id)).map(({ id, status, points, max_points: max, locked }) => ({
      id,
      name: texts.parts[id],
      isLocked: locked === true,
      score: locked ? '' : status === 'scored' ? c.outOf(number(points), number(max)) : status === 'unknown' ? c.unknown : own.notAsked,
      status: status === 'scored' ? 'scored' : 'none',
      points,
      max,
      note: '',
    })),
    lists: ({ components, fit }) => {
      const { matches, mismatches, unknowns } = sortParts(components, fit);
      return ([[texts.matches, matches], [texts.mismatches, mismatches], [texts.unknowns, unknowns]] as const)
        .map(([title, parts]) => ({ title, items: parts.map(({ id }) => texts.parts[id]) }));
    },
    care: ({ grades, notices }) => ({
      title: own.goodToKnow,
      items: [...(grades ? [texts.gradesLabel[grades]] : []), ...notices.map((notice) => texts.notices[notice])],
    }),
    tag: (program) => (program.sample_data ? texts.sampleTag : ''),
    pageNotice: hasSample ? texts.sampleNotice : '',
    fileNotice: hasSample ? own.fileNotice : '',
    excelHint: own.excelHint(data.in_file.ranked + data.in_file.unranked),
    pageNotes: [c.factsNote, c.about.unknown, own.tuitionNote, own.indexNote],
    pdfNotes: [c.about.unknown, c.about.unverified, own.tuitionNote, own.listsNote, own.indexNote],
    excelNotes: [
      own.ranking(data.total), c.about.unknown, c.about.unverified, own.tuitionNote, own.listsNote, own.colors,
      ...(data.total ? [c.about.gold] : []), own.indexNote, ...(hasDeadline ? [c.deadlines.check] : []),
    ],
  };
}

/** The facts of version 2, in the order of its contract. */
const CRITERIA_FACTS = [
  'city', 'degree_level', 'duration_years', 'teaching_language', 'language_level', 'tuition_annual_eur',
  DEADLINES, 'semester_fee_eur', 'places', 'bac_profiles', 'extra_language',
  'living_costs_annual_eur', 'entrance_exam', 'state_funded', 'scholarship', 'dorm', 'theory_practice', 'class_size', 'ownership',
];

export const isCriteriaComparison = (data: ComparisonData): boolean => data.schema_version === '2';

export const comparisonView = (copy: Copy, data: ComparisonData): View =>
  (isCriteriaComparison(data) ? criteriaVersion : firstVersion)(copy, data);
