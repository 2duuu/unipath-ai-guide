/**
 * The latest quiz results, kept while the student visits other pages or signs in.
 * In memory only: never in storage, URLs or router state. The comparison stays longer: keptComparison.ts.
 * Contract: "Results in memory" in docs/contracts.md
 */
import { forgetApplications } from '@/lib/applications';
import { forgetCounted } from '@/lib/comparison/counted';
import { askComparisonLimit, resetComparisonLimit } from '@/lib/comparison/limit';
import { programSelection, universitySelection, type Choice } from '@/lib/comparison/selection';
import { dropFinishedQuizzes } from '@/lib/finishedQuizzes';
import { connectAccount, disconnectAccount } from '@/lib/keptComparison';
import { forgetCosts } from '@/lib/estimates';
import { createStore, useStore } from '@/lib/store';
import { forgetTraining } from '@/lib/training';
import type { AnswerValue, ComparisonProgram, CriteriaResults, Match } from '@/types/quiz';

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
}

/** Why the student went to sign in. It decides where they go next: from the downloads, and to delete results, to /compare. */
export type SignInReason = 'downloads' | 'applications' | 'documents' | 'training' | 'cv' | 'letter' | 'recommendation' | 'costs' | null;

const results = createStore<KeptResults | null>(null);
let signInReason: SignInReason = null;
let generation = 0;
/** The account that was last signed in, until it signs out. */
let lastAccount: number | null = null;

export const programChoice = (program: ComparisonProgram): Choice => ({
  id: program.program_id,
  name: program.program_name,
  label: `${program.program_name}, ${program.university_name}`,
});

export const keptResults = results.get;
export const useKeptResults = () => useStore(results);

/** Changes at sign-out. Results requested before it belong to someone who has left. */
export const resultsGeneration = (): number => generation;

export function keepResults(next: KeptResults): void {
  signInReason = null;
  results.set(next);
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

/** Forget the results on the quiz page. */
export function clearQuizResults(): void {
  signInReason = null;
  results.set(null);
}

/** Forget everything, for example on sign-out. The account keeps what it has. */
export function clearResults(): void {
  generation += 1;
  lastAccount = null;
  clearQuizResults();
  dropFinishedQuizzes();
  disconnectAccount();
  forgetApplications();
  forgetTraining();
  forgetCosts();
  programSelection.clear();
  universitySelection.clear();
  resetComparisonLimit();
  forgetCounted();
}

/** Someone is signed in. What another account left in this tab is not for them. */
export function signedInAs(account: number): void {
  if (lastAccount !== null && lastAccount !== account) clearResults();
  lastAccount = account;
  connectAccount(account);
  void askComparisonLimit();
}
