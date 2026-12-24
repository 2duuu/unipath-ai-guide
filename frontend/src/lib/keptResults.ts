/**
 * The latest quiz results, kept while the student visits other pages or signs in.
 * In memory only: never in storage, URLs or router state.
 * Contract: "Results in memory" in docs/contracts.md
 */
import { programSelection, universitySelection, type Choice } from '@/lib/comparison/selection';
import { createStore, useStore } from '@/lib/store';
import type { AnswerValue, ComparisonData, ComparisonProgram, CriteriaResults, Match } from '@/types/quiz';

export interface KeptResults {
  step: 'results' | 'program-results';
  matchType: 'university' | 'program';
  matches: Match[];
  /** Version 2's results. `matches` is empty then. */
  criteria?: CriteriaResults | null;
  answers: Record<string, AnswerValue>;
  profileId: number | null;
  profileToken: string | null;
  quizVersion: number;
  snapshot: string | null;
  comparison: ComparisonData | null;
}

/** Why the student went to sign in. It decides where they go next. */
export type SignInReason = 'save' | 'downloads' | null;

const results = createStore<KeptResults | null>(null);
let signInReason: SignInReason = null;
let generation = 0;

export const programChoice = (program: ComparisonProgram): Choice => ({
  id: program.program_id,
  name: program.program_name,
  label: `${program.program_name}, ${program.university_name}`,
});

export const keptResults = results.get;
export const useKeptResults = () => useStore(results);

/** Changes at sign-out. Results requested before it belong to someone who has left. */
export const resultsGeneration = (): number => generation;

/** Keep new results, unless `requestedIn` is an earlier generation. Selected programs that are not in them any more are dropped. */
export function keepResults(next: KeptResults, requestedIn: number): void {
  if (requestedIn !== generation) return;
  signInReason = null;
  results.set(next);
  programSelection.keepOnly((next.comparison?.programs ?? []).map((program) => program.program_id));
}

export const setSignInReason = (reason: SignInReason): void => {
  signInReason = reason;
};

/** The reason is used once. */
export function takeSignInReason(): SignInReason {
  const reason = signInReason;
  signInReason = null;
  return reason;
}

/** Forget the results and the programs chosen from them. */
export function clearQuizResults(): void {
  signInReason = null;
  results.set(null);
  programSelection.clear();
}

/** Forget everything, for example on sign-out. */
export function clearResults(): void {
  generation += 1;
  clearQuizResults();
  universitySelection.clear();
}
