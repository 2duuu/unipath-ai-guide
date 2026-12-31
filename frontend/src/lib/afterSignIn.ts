/** What happens to the quiz after login or signup. */
import { getCopy } from '@/i18n';
import { saveFinishedQuizzes } from '@/lib/finishedQuizzes';
import { keptResults, takeSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';

const PATHS = {
  downloads: ROUTES.compare, applications: ROUTES.applications, documents: ROUTES.documents,
  training: ROUTES.training, cv: ROUTES.cv, letter: ROUTES.letter, recommendation: ROUTES.recommendation,
  costs: ROUTES.costs,
};

export interface SignedIn {
  /** What to tell the student about a quiz taken before, if there was one. */
  message: { title: string; description: string; variant?: 'destructive' } | null;
  path: string;
  /** Router state for that page: where focus goes. */
  state?: { focusHeading: true };
}

/** Save the quizzes taken before signing in, if any, and say where to go next. */
export async function finishSignIn(): Promise<SignedIn> {
  const saving = await saveFinishedQuizzes();
  const copy = getCopy();
  const message = saving === 'none' ? null
    : saving === 'saved' ? { title: copy.auth.quizSavedTitle, description: copy.quiz.savingState.saved }
    : { title: copy.common.warning, description: copy.quiz.savingState.failed, variant: 'destructive' as const };
  const reason = takeSignInReason();
  if (reason) return { message, path: PATHS[reason], state: { focusHeading: true } };
  return { message, path: keptResults() ? ROUTES.quiz : ROUTES.home };
}
