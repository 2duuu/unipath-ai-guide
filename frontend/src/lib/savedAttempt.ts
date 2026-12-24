import { getCopy } from '@/i18n';
import { matchListName, type SaveQuizAttemptRequest } from '@/types/quiz';
import type { PendingQuizData } from './pendingQuiz';

/** The request that saves a finished quiz, right away or after signing in. */
export function savedAttempt(
  { quizType, answers, matches, quizVersion = 1 }: Pick<PendingQuizData, 'quizType' | 'answers' | 'matches' | 'quizVersion'>,
): SaveQuizAttemptRequest {
  const [best] = matches;
  return {
    quiz_type: quizType,
    num_questions: Object.keys(answers).length,
    main_match: best ? (quizType === 'initial' ? best.university_name : best.program_name) : getCopy().quiz.noMatch,
    score_percentage: best ? best.match_score : 0,
    matched_universities: matches.map(matchListName),
    quiz_answers: answers,
    quiz_version: quizVersion,
  };
}
