import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ApiError,
  getInitialQuestions,
  submitInitialQuiz,
  getExtendedQuestions,
  submitExtendedQuiz,
  submitFeedback,
  saveQuizAttempt,
} from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { clearPendingQuiz, savePendingQuiz } from '@/lib/pendingQuiz';
import {
  clearResults, dropKeptResults, keepResults, keptResults, resultsGeneration, type KeptResults,
} from '@/lib/keptResults';
import { MAX_COMPARED, useProgramComparison } from '@/hooks/useProgramComparison';
import { CompareButton, focusComparison, ProgramComparison } from '@/components/comparison/ProgramComparison';
import { matchListName } from '@/types/quiz';
import type {
  Question,
  Answer,
  AnswerValue,
  Match,
  UniversityMatch,
  ProgramMatch,
} from '@/types/quiz';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import './Quiz.css';
import { getCopy, useCopy, useLanguage } from '@/i18n';
import { ROUTES } from '@/lib/routes';

/** Shown when the quiz profile token no longer works. Takes focus so it is noticed. */
function SessionExpired({ onRestart }: { onRestart: () => void }) {
  const { sessionExpired } = useCopy().quiz;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="session-expired" role="alert" tabIndex={-1} ref={ref}>
      <p>{sessionExpired.message}</p>
      <button className="action-button primary" onClick={onRestart}>
        {sessionExpired.restart}
      </button>
    </div>
  );
}

const isSessionExpired = (err: unknown) => err instanceof ApiError && err.status === 403;

export default function Quiz() {
  const en = useCopy();
  const q = en.quiz;
  const { user } = useAuth();
  const navigate = useNavigate();
  
  // State management. Results kept while the student signed in are shown again.
  const [restored] = useState(keptResults);
  const [step, setStep] = useState<'initial' | 'results' | 'extended' | 'program-results' | 'feedback'>(restored?.step ?? 'initial');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(restored?.answers ?? {});
  const [profileId, setProfileId] = useState<number | null>(restored?.profileId ?? null);
  const [profileToken, setProfileToken] = useState<string | null>(restored?.profileToken ?? null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [matches, setMatches] = useState<Match[]>(restored?.matches ?? []);
  const [matchType, setMatchType] = useState<'university' | 'program'>(restored?.matchType ?? 'university');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const comparison = useProgramComparison(restored?.comparison);
  const [snapshot, setSnapshot] = useState<string | null>(restored?.snapshot ?? null);
  
  // Feedback state
  const [rating, setRating] = useState(0);
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [comments, setComments] = useState('');

  // Fetch initial questions on mount, unless there are results to come back to
  useEffect(() => {
    dropKeptResults();
    if (!restored) fetchInitialQuestions();
    else if (restored.leftBy === 'downloads') focusComparison();
  }, [restored]);

  // Keep the results of a signed-out student who leaves the page, for example to sign in.
  const leftBy = useRef<KeptResults['leftBy']>('other');
  const generation = useRef(resultsGeneration());
  const keepOnLeave = useRef<() => void>();
  useEffect(() => {
    keepOnLeave.current = () => {
      if (step !== 'results' && step !== 'program-results') return;
      if (leftBy.current === 'other' && localStorage.getItem('access_token')) return;
      keepResults({
        step, matchType, matches, answers, profileId, profileToken, snapshot,
        comparison: { data: comparison.data, selected: comparison.selected },
        leftBy: leftBy.current,
      }, generation.current);
    };
  });
  useEffect(() => () => keepOnLeave.current?.(), []);

  const language = useLanguage();

  // After a change of step, start at the top with focus on the new heading.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(restored?.leftBy === 'downloads' ? step : 'initial');
  useEffect(() => {
    if (loading || shownStep.current === step || !headingRef.current) return;
    shownStep.current = step;
    window.scrollTo({ top: 0 });
    headingRef.current.focus({ preventScroll: true });
  });

  // Switching language mid-quiz: fetch the same questions in the new
  // language. Answers are keyed by question/option id, so they and the
  // current position are kept. If the request fails, keep what is shown.
  const questionsLanguage = useRef(language);
  useEffect(() => {
    if (questionsLanguage.current === language) return;
    questionsLanguage.current = language;
    const request =
      step === 'initial' ? getInitialQuestions()
      : step === 'extended' && profileToken ? getExtendedQuestions(profileToken)
      : null;
    if (!request) return;
    let cancelled = false;
    request
      .then((data) => {
        if (cancelled || data.questions.length === 0) return;
        setQuestions(data.questions);
        setCurrentQuestionIndex((index) => Math.min(index, data.questions.length - 1));
      })
      .catch((err) => {
        // Keep the questions already on screen.
        if (!cancelled && step === 'extended' && isSessionExpired(err)) setSessionExpired(true);
      });
    return () => {
      cancelled = true;
    };
  }, [language, step, profileToken]);

  const optionLabel = (question: Question, option: string) =>
    (question.labels?.[option] ?? option.replace(/_/g, ' ')).toLocaleUpperCase(en.meta.locale);

  const fetchInitialQuestions = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getInitialQuestions();
      setQuestions(data.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : getCopy().common.genericError);
    } finally {
      setLoading(false);
    }
  };

  const fetchExtendedQuestions = async (profileToken: string, keepAnswers = false) => {
    setLoading(true);
    setError(null);
    setSessionExpired(false);
    try {
      const data = await getExtendedQuestions(profileToken);
      setQuestions(data.questions);
      setCurrentQuestionIndex(0);
      if (!keepAnswers) setAnswers({});
      setStep('extended');
    } catch (err) {
      if (isSessionExpired(err)) setSessionExpired(true);
      else setError(err instanceof Error ? err.message : en.common.genericError);
    } finally {
      setLoading(false);
    }
  };

  const handleAnswer = (questionId: string, answer: AnswerValue) => {
    setAnswers(prev => {
      const newAnswers = { ...prev, [questionId]: answer };
      // Mark quiz as started when first question is answered
      if (Object.keys(newAnswers).length === 1) {
        localStorage.setItem('quizStarted', 'true');
      }
      return newAnswers;
    });
  };

  const handleNext = () => {
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(prev => prev + 1);
      // Scroll to top of the page
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      submitQuiz();
    }
  };

  const handlePrevious = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(prev => prev - 1);
      // Scroll to top of the page
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const submitQuiz = async () => {
    setLoading(true);
    setError(null);
    setSessionExpired(false);
    
    try {
      const answerArray: Answer[] = Object.entries(answers).map(([question_id, answer]) => ({
        question_id,
        answer
      }));

      // Results from now on belong to whoever is using the page now.
      generation.current = resultsGeneration();
      leftBy.current = 'other';
      // A quiz that waited for a login has earlier answers.
      clearPendingQuiz();
      if (step === 'initial') {
        const data = await submitInitialQuiz({ answers: answerArray });
        setProfileId(data.profile_id);
        setProfileToken(data.profile_token);
        setMatches(data.matches);
        setMatchType(data.match_type);
        setStep('results');
      } else if (step === 'extended' && profileToken) {
        const data = await submitExtendedQuiz({ answers: answerArray }, profileToken);
        setMatches(data.matches);
        setMatchType(data.match_type);
        setSnapshot(data.snapshot);
        if (data.comparison) comparison.update(data.comparison);
        setStep('program-results');
      }
    } catch (err) {
      if (step === 'extended' && isSessionExpired(err)) setSessionExpired(true);
      else setError(err instanceof Error ? err.message : en.common.genericError);
    } finally {
      setLoading(false);
    }
  };

  /** Store the quiz, so that it is saved to the account after login or signup. */
  const saveOnSignIn = (quizType: 'initial' | 'extended', by: 'save' | 'downloads') => {
    savePendingQuiz({ quizType, answers, matches, profileId });
    leftBy.current = by;
  };

  /** Keep the quiz in localStorage and sign in first; it is saved after that. */
  const saveAfterLogin = (quizType: 'initial' | 'extended') => {
    saveOnSignIn(quizType, 'save');
    navigate(`${ROUTES.login}?redirect=quiz-save`);
  };

  const handleSaveQuizAttempt = async (quizType: 'initial' | 'extended') => {
    if (!user?.id) {
      saveAfterLogin(quizType);
      return;
    }

    setSavingQuiz(true);
    try {
      const mainMatch = matches[0] ? (quizType === 'initial' ? (matches[0] as UniversityMatch).university_name : (matches[0] as ProgramMatch).program_name) : q.noMatch;
      const score = matches[0] ? (quizType === 'initial' ? (matches[0] as UniversityMatch).match_score : (matches[0] as ProgramMatch).match_score) : 0;
      const matchedList = matches.map(matchListName);

      await saveQuizAttempt({
        quiz_type: quizType,
        num_questions: Object.keys(answers).length,
        main_match: mainMatch,
        score_percentage: score,
        matched_universities: matchedList,
        quiz_answers: answers
      });

      // An earlier copy that waited for a login must not be saved a second time.
      clearPendingQuiz();

      // Dispatch event to refresh quiz results in Account page
      window.dispatchEvent(new CustomEvent('quizSaved'));

      alert(q.savedAlert);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        saveAfterLogin(quizType);
        return;
      }
      alert(q.saveFailed(err instanceof Error ? err.message : en.common.unknownError));
    } finally {
      setSavingQuiz(false);
    }
  };

  /** Clear everything the quiz knows about the student, on the page and in the browser. */
  const restartQuiz = () => {
    clearPendingQuiz();
    clearResults();
    localStorage.removeItem('quizStarted');
    localStorage.removeItem('quizProgress');
    comparison.clear();
    setSnapshot(null);
    setStep('initial');
    setCurrentQuestionIndex(0);
    setAnswers({});
    setMatches([]);
    setProfileId(null);
    setProfileToken(null);
    setSessionExpired(false);
    setRating(0);
    setHelpful(null);
    setComments('');
    fetchInitialQuestions();
  };

  const handleSubmitFeedback = async () => {
    if (!profileToken || rating === 0 || helpful === null) {
      setError(q.feedback.incomplete);
      return;
    }

    setLoading(true);
    setError(null);
    setSessionExpired(false);

    try {
      await submitFeedback({ rating, helpful, comments }, profileToken);

      alert(q.feedback.thanks);
      restartQuiz();
    } catch (err) {
      if (isSessionExpired(err)) setSessionExpired(true);
      else setError(err instanceof Error ? err.message : en.common.genericError);
    } finally {
      setLoading(false);
    }
  };

  const renderQuestion = (question: Question) => {
    const currentAnswer = answers[question.id];

    switch (question.type) {
      case 'choice':
        return (
          <div className="question-options">
            {question.options?.map(option => (
              <button
                key={option}
                className={`option-button ${currentAnswer === option ? 'selected' : ''}`}
                onClick={() => handleAnswer(question.id, option)}
              >
                <div className="option-label">{optionLabel(question, option)}</div>
                {question.descriptions && (
                  <div className="option-description">{question.descriptions[option]}</div>
                )}
              </button>
            ))}
          </div>
        );

      case 'multiple_choice':
        return (
          <div className="question-options multiple">
            {question.options?.map(option => {
              const selected = Array.isArray(currentAnswer) && currentAnswer.includes(option);
              return (
                <button
                  key={option}
                  className={`option-button ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    const current = Array.isArray(currentAnswer) ? currentAnswer : [];
                    const updated = selected
                      ? current.filter(v => v !== option)
                      : [...current, option];
                    handleAnswer(question.id, updated);
                  }}
                >
                  <div className="option-label">{optionLabel(question, option)}</div>
                  {question.descriptions && (
                    <div className="option-description">{question.descriptions[option]}</div>
                  )}
                </button>
              );
            })}
          </div>
        );

      case 'number':
        return (
          <input
            type="number"
            className="number-input"
            value={currentAnswer || ''}
            onChange={(e) => handleAnswer(question.id, parseFloat(e.target.value))}
            min={question.min}
            max={question.max}
            step={question.step}
          />
        );

      case 'range':
        return (
          <div className="range-input">
            <input
              type="range"
              value={currentAnswer || question.min || 0}
              onChange={(e) => handleAnswer(question.id, parseInt(e.target.value))}
              min={question.min}
              max={question.max}
              step={question.step}
            />
            <span className="range-value">{currentAnswer || question.min || 0}</span>
          </div>
        );

      case 'text':
      default:
        return (
          <input
            type="text"
            className="text-input"
            value={currentAnswer || ''}
            onChange={(e) => handleAnswer(question.id, e.target.value)}
            placeholder={q.answerPlaceholder}
          />
        );
    }
  };

  const renderMatches = () => {
    if (matches.length === 0) return <p>{q.noMatches}</p>;

    const safety = matches.filter(m => m.match_type === 'safety');
    const target = matches.filter(m => m.match_type === 'target');
    const reach = matches.filter(m => m.match_type === 'reach');

    const renderMatchCard = (match: Match) => {
      const isProgram = 'program_name' in match;
      
      return (
        <div 
          key={isProgram ? (match as ProgramMatch).program_id : (match as UniversityMatch).university_name} 
          className="match-card"
        >
          <div className="match-header">
            <h3>{isProgram ? (match as ProgramMatch).program_name : (match as UniversityMatch).university_name}</h3>
            <span className={`match-badge ${match.match_type}`}>
              {q.badge[match.match_type] ?? match.match_type.toUpperCase()}
            </span>
          </div>
          
          <div className="match-score">
            <div className="score-circle">{match.match_score.toFixed(0)}</div>
            <span>{q.matchScore}</span>
          </div>

          {isProgram ? (
            <>
              <p><strong>{q.fields.university}</strong> {(match as ProgramMatch).university_name}</p>
              <p><strong>{q.fields.location}</strong> {(match as ProgramMatch).university_location}</p>
              <p><strong>{q.fields.degree}</strong> {(match as ProgramMatch).degree_level.toUpperCase()} {(match as ProgramMatch).duration_years ? q.years((match as ProgramMatch).duration_years) : `(${en.comparison.unknown})`}</p>
              <p><strong>{q.fields.language}</strong> {(match as ProgramMatch).language || en.comparison.unknown}</p>
              <p><strong>{q.fields.tuition}</strong> {match.tuition_annual === null ? en.comparison.tuitionUnknown : q.perYear(en.format.number(match.tuition_annual))}</p>
              {(match as ProgramMatch).strength_rating && (
                <p><strong>{q.fields.rating}</strong> {(match as ProgramMatch).strength_rating}/10</p>
              )}
            </>
          ) : (
            <>
              <p><strong>{q.fields.location}</strong> {(match as UniversityMatch).location}</p>
              <p><strong>{q.fields.tuition}</strong> {q.perYear(en.format.number(match.tuition_annual))}</p>
              <p><strong>{q.fields.acceptanceRate}</strong> {((match as UniversityMatch).acceptance_rate * 100).toFixed(0)}%</p>
              <p><strong>{q.fields.size}</strong> {(match as UniversityMatch).size}</p>
              <p><strong>{q.fields.strongPrograms}</strong> {(match as UniversityMatch).strong_programs.join(', ')}</p>
            </>
          )}
          
          <div className="match-reasoning">
            <strong>{q.whyThisMatch}</strong>
            <p>{match.reasoning_translations?.[language] ?? match.reasoning}</p>
          </div>

          {isProgram && <CompareButton comparison={comparison} programId={(match as ProgramMatch).program_id} />}
        </div>
      );
    };

    return (
      <div className="matches-container">
        {safety.length > 0 && (
          <div className="match-group">
            <h2 className="match-group-title safety">{q.groups.safety(matchType === 'program')}</h2>
            <div className="match-grid">{safety.map(renderMatchCard)}</div>
          </div>
        )}

        {target.length > 0 && (
          <div className="match-group">
            <h2 className="match-group-title target">{q.groups.target(matchType === 'program')}</h2>
            <div className="match-grid">{target.map(renderMatchCard)}</div>
          </div>
        )}

        {reach.length > 0 && (
          <div className="match-group">
            <h2 className="match-group-title reach">{q.groups.reach(matchType === 'program')}</h2>
            <div className="match-grid">{reach.map(renderMatchCard)}</div>
          </div>
        )}

        <div className="strategy-box">
          <h3>{q.strategyTitle}</h3>
          <ul>
            <li>{q.strategy.safety(safety.length, matchType === 'program')}</li>
            <li>{q.strategy.target(target.length, matchType === 'program')}</li>
            <li>{q.strategy.reach(reach.length, matchType === 'program')}</li>
          </ul>
        </div>
      </div>
    );
  };

  const expiredNotice = sessionExpired && <SessionExpired onRestart={restartQuiz} />;

  // Main render
  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="loading" role="status">{en.common.loading}</div>
        </div>
        <Footer />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="error">
            <h2>{en.common.error}</h2>
            <p>{error}</p>
            <button onClick={() => window.location.reload()}>{en.common.retry}</button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  // Question screen
  if ((step === 'initial' || step === 'extended') && questions.length > 0) {
    const currentQuestion = questions[currentQuestionIndex];
    const progress = ((currentQuestionIndex + 1) / questions.length) * 100;

    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="quiz-header">
            <h1 ref={headingRef} tabIndex={-1}>{step === 'initial' ? q.title.initial : q.title.extended}</h1>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <p className="progress-text">
              {q.progress(currentQuestionIndex + 1, questions.length)}
            </p>
          </div>

          <div className="question-container">
            <h2 className="question-text">{currentQuestion.question}</h2>
            {renderQuestion(currentQuestion)}
          </div>

          {expiredNotice}

          <div className="navigation-buttons">
            <button
              className="nav-button secondary"
              onClick={handlePrevious}
              disabled={currentQuestionIndex === 0}
            >
              {q.previous}
            </button>
            <button
              className="nav-button primary"
              onClick={handleNext}
              disabled={!answers[currentQuestion.id]}
            >
              {currentQuestionIndex === questions.length - 1 ? q.submit : q.next}
            </button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  // Results screen
  if (step === 'results') {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="results-header">
            <h1 ref={headingRef} tabIndex={-1}>{q.universityResultsTitle}</h1>
            <p>{q.universityResultsIntro}</p>
          </div>

          {renderMatches()}

          {expiredNotice}

          <div className="results-actions">
            <button
              className="action-button primary"
              onClick={() => handleSaveQuizAttempt('initial')}
              disabled={savingQuiz}
            >
              {savingQuiz ? q.saving : q.saveQuick}
            </button>
            <button
              className="action-button primary"
              onClick={() => profileToken && fetchExtendedQuestions(profileToken)}
            >
              {q.takeExtended}
            </button>
            <button
              className="action-button secondary"
              onClick={() => setStep('feedback')}
            >
              {q.giveFeedback}
            </button>
            <button className="action-button secondary" onClick={restartQuiz}>
              {en.comparison.startOver}
            </button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  // Program results screen
  if (step === 'program-results') {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="results-header">
            <h1 ref={headingRef} tabIndex={-1}>{q.programResultsTitle}</h1>
            <p>{q.programResultsIntro}</p>
          </div>

          {renderMatches()}

          {comparison.selected.length > 0 && (
            <div className="comparison-jump">
              <button type="button" className="compare-button" onClick={focusComparison}>
                {en.comparison.goTo(comparison.selected.length, MAX_COMPARED)}
              </button>
            </div>
          )}
          {snapshot && (
            <ProgramComparison
              comparison={comparison}
              snapshot={snapshot}
              onSignIn={() => saveOnSignIn('extended', 'downloads')}
            />
          )}

          {expiredNotice}

          <div className="results-actions">
            <button
              className="action-button primary"
              onClick={() => handleSaveQuizAttempt('extended')}
              disabled={savingQuiz}
            >
              {savingQuiz ? q.saving : q.saveFull}
            </button>
            <button
              className="action-button secondary"
              onClick={() => setStep('feedback')}
            >
              {q.giveFeedback}
            </button>
            <button
              className="action-button secondary"
              onClick={() => profileToken && fetchExtendedQuestions(profileToken, true)}
            >
              {en.comparison.editAnswers}
            </button>
            <button className="action-button secondary" onClick={restartQuiz}>
              {en.comparison.startOver}
            </button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  // Feedback screen
  if (step === 'feedback') {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="quiz-container">
          <div className="feedback-container">
            <h1 ref={headingRef} tabIndex={-1}>{q.feedback.title}</h1>
            <p>{q.feedback.intro}</p>

            <div className="feedback-section">
              <label>{q.feedback.ratingQuestion}</label>
              <div className="star-rating">
                {[1, 2, 3, 4, 5].map(star => (
                  <button
                    key={star}
                    className={`star ${rating >= star ? 'filled' : ''}`}
                    onClick={() => setRating(star)}
                    aria-label={q.feedback.star(star)}
                    aria-pressed={rating >= star}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>

            <div className="feedback-section">
              <label>{q.feedback.helpfulQuestion}</label>
              <div className="yes-no-buttons">
                <button
                  className={`yes-no-button ${helpful === true ? 'selected' : ''}`}
                  onClick={() => setHelpful(true)}
                >
                  {q.feedback.yes}
                </button>
                <button
                  className={`yes-no-button ${helpful === false ? 'selected' : ''}`}
                  onClick={() => setHelpful(false)}
                >
                  {q.feedback.no}
                </button>
              </div>
            </div>

            <div className="feedback-section">
              <label htmlFor="feedback-comments">{q.feedback.comments}</label>
              <textarea
                id="feedback-comments"
                className="feedback-textarea"
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder={q.feedback.commentsPlaceholder}
                rows={4}
              />
            </div>

            {expiredNotice}

            <button
              className="action-button primary"
              onClick={handleSubmitFeedback}
              disabled={rating === 0 || helpful === null}
            >
              {q.feedback.submit}
            </button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return null;
}
