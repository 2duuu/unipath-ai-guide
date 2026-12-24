/** What happens to the quiz after login or signup. */
import { autoSavePendingQuiz, type AutoSaveResult } from '@/lib/autoSavePendingQuiz';
import { keptResults, takeSignInReason } from '@/lib/keptResults';
import { hasPendingQuiz } from '@/lib/pendingQuiz';
import { ROUTES } from '@/lib/routes';

export interface SignedIn {
  saved: AutoSaveResult | null;
  path: string;
  /** Router state for that page: where focus goes. */
  state?: { focusHeading: true };
}

/** Save the waiting quiz, if any, and say where to go next. */
export async function finishSignIn(): Promise<SignedIn> {
  const saved = hasPendingQuiz() ? await autoSavePendingQuiz() : null;
  const reason = takeSignInReason();
  if (keptResults() && reason === 'downloads') {
    return { saved, path: ROUTES.compare, state: { focusHeading: true } };
  }
  if (keptResults() && reason !== 'save') return { saved, path: ROUTES.quiz };
  return { saved, path: saved ? ROUTES.account : ROUTES.home };
}
