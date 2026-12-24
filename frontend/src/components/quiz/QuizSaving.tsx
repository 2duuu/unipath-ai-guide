/** Says whether the finished quiz is in the student's account. */
import { Link } from 'react-router-dom';
import { useCopy } from '@/i18n';
import { saveFinishedQuizzes, useSavingState } from '@/lib/finishedQuizzes';
import { ROUTES } from '@/lib/routes';

export function QuizSaving() {
  const copy = useCopy();
  const state = useSavingState();
  const texts: Record<string, string> = copy.quiz.savingState;
  return (
    <div className="quiz-notice">
      <span role="status">{texts[state] ?? ''}</span>{' '}
      {state === 'signedOut' && <Link to={ROUTES.login}>{copy.comparison.exports.signIn}</Link>}
      {state === 'failed' && (
        <button type="button" onClick={() => void saveFinishedQuizzes()}>{copy.common.tryAgain}</button>
      )}
    </div>
  );
}
