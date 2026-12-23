/**
 * Quiz results kept while the student signs in, so they can come back to them.
 * In memory only: never in storage, URLs or router state.
 * Contract: "Signing in from the results" in docs/contracts.md
 */
import type { AnswerValue, ComparisonData, Match } from '@/types/quiz';

export interface KeptResults {
  step: 'results' | 'program-results';
  matchType: 'university' | 'program';
  matches: Match[];
  answers: Record<string, AnswerValue>;
  profileId: number | null;
  profileToken: string | null;
  snapshot: string | null;
  comparison: { data: ComparisonData | null; selected: number[] };
  /** How the student left the results. After "save" they go to their account, not back. */
  leftBy: 'save' | 'downloads' | 'other';
}

let kept: KeptResults | null = null;
let generation = 0;

/** Pass this to keepResults, so results from before a sign-out are never kept. */
export const resultsGeneration = (): number => generation;

export function keepResults(results: KeptResults, from: number): void {
  if (from === generation) kept = results;
}

export const keptResults = (): KeptResults | null => kept;

/** Forget the kept results after they were used. */
export function dropKeptResults(): void {
  kept = null;
}

/** Forget the kept results, and those of a page that is still open. */
export function clearResults(): void {
  kept = null;
  generation += 1;
}
