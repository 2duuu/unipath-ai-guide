/** What happens to the quiz after login or signup. */
import { autoSavePendingQuiz, type AutoSaveResult } from '@/lib/autoSavePendingQuiz';
import { dropKeptResults, keptResults } from '@/lib/keptResults';
import { hasPendingQuiz } from '@/lib/pendingQuiz';
import { ROUTES } from '@/lib/routes';

/** Save the waiting quiz, if any, and say where to go next. */
export async function finishSignIn(): Promise<{ saved: AutoSaveResult | null; path: string }> {
  const saved = hasPendingQuiz() ? await autoSavePendingQuiz() : null;
  const results = keptResults();
  if (results && results.leftBy !== 'save') return { saved, path: ROUTES.quiz };
  dropKeptResults();
  return { saved, path: saved ? ROUTES.account : ROUTES.home };
}
