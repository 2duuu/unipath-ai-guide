/**
 * Version 2's answers: which question is answered, and what each control changes. And the parts of its score.
 * Contract: docs/decisions/0018-quiz-v2-pages.md
 */
import type { AnswerValue, CriteriaFit, CriteriaPart, FieldsAnswer, GradesAnswer, PlaceAnswer, Question } from '@/types/quiz';

/** Every question of version 2 can be skipped; version 1's questions do not say so. */
export const isCriteriaQuestion = (question: Question): boolean => question.optional === true;

/** The student chose a diploma that has result ranges, but no range yet. */
export function lacksGradeRange(question: Question, answer: AnswerValue | undefined): boolean {
  if (question.type !== 'grades' || !answer) return false;
  const { diploma, range } = answer as GradesAnswer;
  return !range && (question.ranges?.[diploma] ?? []).length > 0;
}

export function isAnswered(question: Question, answer: AnswerValue | undefined): boolean {
  if (answer === undefined) return false;
  if (typeof answer === 'string') return answer.trim() !== '';
  if (Array.isArray(answer)) return answer.length > 0;
  if (question.type === 'fields') return (answer as FieldsAnswer).options.length > 0;
  if (question.type === 'grades') return !lacksGradeRange(question, answer);
  if (question.type === 'place') {
    const { kind, cities = [] } = answer as PlaceAnswer;
    return kind !== 'cities' || cities.length > 0;
  }
  return true;
}

/** The answers to submit: only finished ones, to questions that were asked. */
export const finishedAnswers = (questions: Question[], answers: Record<string, AnswerValue>) =>
  Object.fromEntries(
    questions.filter((question) => isAnswered(question, answers[question.id])).map(({ id }) => [id, answers[id]]),
  );

/** Chooses or clears an option. An exclusive option and the others replace each other. */
export function toggle(chosen: string[], option: string, exclusive: string[] = []): string[] {
  if (chosen.includes(option)) return chosen.filter((each) => each !== option);
  if (exclusive.includes(option)) return [option];
  return [...chosen.filter((each) => !exclusive.includes(each)), option];
}

/** The main field stays while it is chosen; otherwise it is the first chosen one. */
export function toggleField({ options, main }: FieldsAnswer, option: string): FieldsAnswer {
  const next = toggle(options, option);
  return { options: next, main: next.includes(main) ? main : next[0] };
}

const LISTED = 3;
/** Shares of a part's points. The small margin is for rounding errors. */
const MATCHES_FROM = 0.7;
const MISSES_UP_TO = 0.4;
const MARGIN = 1e-9;

/** What matches the answers, what does not and what is unknown, the most important first. `fit`: the server's own lists. */
export function sortParts<T extends Pick<CriteriaPart, 'points' | 'max_points'> & { id: string; status: string }>(parts: T[], fit?: CriteriaFit) {
  const unknowns = parts.filter(({ status }) => status === 'unknown');
  if (fit) {
    const named = (ids: string[]) => ids.map((id) => parts.find((part) => part.id === id)).filter(Boolean);
    return { matches: named(fit.matches), mismatches: named(fit.mismatches), unknowns };
  }
  const scored = parts.filter(({ status }) => status === 'scored');
  const missing = ({ points, max_points }: T) => max_points - points;
  return {
    matches: scored
      .filter(({ points, max_points }) => points >= MATCHES_FROM * max_points - MARGIN)
      .sort((a, b) => b.points - a.points)
      .slice(0, LISTED),
    mismatches: scored
      .filter(({ points, max_points }) => points <= MISSES_UP_TO * max_points + MARGIN)
      .sort((a, b) => missing(b) - missing(a))
      .slice(0, LISTED),
    unknowns,
  };
}
