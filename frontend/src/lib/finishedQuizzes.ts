/**
 * Saves every finished quiz to the account's history, once. Without a sign-in they wait in memory.
 * Contract: "Every quiz is saved" in docs/contracts.md
 */
import { createStore, useStore } from '@/lib/store';
import { getCopy } from '@/i18n';
import { ApiError, authHeaders, saveQuizAttempt } from '@/services/api';
import { matchListName, type AnswerValue, type SavedMatch } from '@/types/quiz';

export interface FinishedQuiz {
  type: 'initial' | 'extended';
  answers: Record<string, AnswerValue>;
  matches: SavedMatch[];
  /** The version of the quiz. */
  version: number;
}

export type SavingState = 'none' | 'saving' | 'saved' | 'signedOut' | 'failed';

const state = createStore<SavingState>('none');
/** Not saved yet, oldest first. A new list for each person. */
let waiting: FinishedQuiz[] = [];
let running: Promise<void> | null = null;

function send({ type, answers, matches, version }: FinishedQuiz) {
  const [best] = matches;
  return saveQuizAttempt({
    quiz_type: type,
    num_questions: Object.keys(answers).length,
    main_match: !best ? getCopy().quiz.noMatch : best.program_name ?? best.university_name,
    score_percentage: best?.match_score ?? 0,
    matched_universities: matches.map(matchListName),
    quiz_answers: answers,
    quiz_version: version,
  });
}

async function run(): Promise<void> {
  const own = waiting;
  while (own.length) {
    if (!authHeaders().Authorization) {
      state.set('signedOut');
      return;
    }
    state.set('saving');
    try {
      await send(own[0]);
    } catch (error) {
      if (own === waiting) state.set(error instanceof ApiError && error.status === 401 ? 'signedOut' : 'failed');
      return;
    }
    own.shift();
    if (own !== waiting) return; // signed out meanwhile
  }
  state.set('saved');
}

/** Save what is not saved yet, and say how it went. */
export async function saveFinishedQuizzes(): Promise<SavingState> {
  if (!waiting.length) return 'none';
  if (!running) {
    const own = run().finally(() => {
      // After "Start over" another one may be running.
      if (running === own) running = null;
    });
    running = own;
  }
  await running;
  return state.get();
}

export function addFinishedQuiz(quiz: FinishedQuiz): void {
  waiting.push(quiz);
  void saveFinishedQuizzes().then(() => {
    // It may have come just as the one before was done.
    if (waiting.includes(quiz) && state.get() === 'saved') void saveFinishedQuizzes();
  });
}

/** Forget quizzes that are not saved, on "Start over" and at sign-out. */
export function dropFinishedQuizzes(): void {
  waiting = [];
  running = null;
  state.set('none');
}

export const useSavingState = (): SavingState => useStore(state);
