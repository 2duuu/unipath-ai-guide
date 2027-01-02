/** Short questions about a section, and a paragraph by the AI when the student asks for it. Contract: "A section" in docs/decisions/0033-motivation-letter.md, and 0041 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Sparkles } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { useCopy, useLanguage, type Language } from '@/i18n';
import { withoutControls } from '@/lib/cv';
import { MAX_ANSWER, MAX_ANSWERS } from '@/lib/letter';
import { authHeaders } from '@/services/api';
import { interviewForLetter, LETTER_TOPICS, type LetterAnswer, type LetterSection, type RephraseFailure } from '@/services/training';

const CAN_TRY_AGAIN: readonly RephraseFailure[] = ['provider_unavailable', 'invalid_output', 'no_facts'];
const FAILED = { question: null, about: null, paragraph: null, fallback_reason: 'provider_unavailable' } as const;

interface Talk {
  isWorking: boolean;
  /** The student wants the paragraph now. */
  isLast: boolean;
  /** It came while the student was writing somewhere else. */
  isUnseen: boolean;
  question: string | null;
  about: string | null;
  /** The AI has nothing left to ask. */
  isDone: boolean;
  paragraph: string | null;
  failure: RephraseFailure | null;
}
const IDLE: Talk = { isWorking: false, isLast: false, isUnseen: false, question: null, about: null, isDone: false, paragraph: null, failure: null };

function AnswerField({ label, value, onChange, fieldRef, readOnly, describedBy }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  fieldRef?: RefObject<HTMLTextAreaElement>;
  readOnly?: boolean;
  describedBy?: string;
}) {
  return (
    <Field label={label}>
      {(field) => (
        <textarea
          {...field}
          aria-describedby={describedBy}
          ref={fieldRef}
          rows={2}
          autoComplete="off"
          maxLength={MAX_ANSWER}
          readOnly={readOnly}
          value={value}
          onChange={(event) => onChange(withoutControls(event.target.value))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
      )}
    </Field>
  );
}

function Given({ given, onChange, onEdit }: {
  given: LetterAnswer;
  onChange: (answer: string) => void;
  /** What is typed but not saved yet, or null. */
  onEdit: (answer: string | null) => void;
}) {
  const { letter: t } = useCopy().training;
  const [text, setText] = useState<string | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const isOpen = text !== null;
  const edit = (words: string | null) => {
    setText(words);
    onEdit(words);
  };
  useEffect(() => {
    if (isOpen) fieldRef.current?.focus();
    else if (wasOpen.current) buttonRef.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  if (text !== null) {
    return (
      <li>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onChange(text.trim());
            edit(null);
          }}
        >
          <AnswerField label={given.question} value={text} onChange={edit} fieldRef={fieldRef} />
          <div className="training-buttons">
            <button type="submit" className="applications-button">{t.save}</button>
            <button type="button" className="applications-quiet" onClick={() => edit(null)}>{t.cancel}</button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li>
      <p className="applications-small">{given.question}</p>
      <p className="letter-said">{given.answer}</p>
      <button type="button" className="applications-quiet" ref={buttonRef} aria-label={t.change(given.question)} onClick={() => setText(given.answer)}>
        {t.change('').replace(/[:\s]+$/, '')}
      </button>
    </li>
  );
}

export function LetterInterview({ application, section, language, answers, hasAi, onAnswers, onUse, pending }: {
  application: number;
  section: LetterSection;
  /** Of the letter. */
  language: Language;
  answers: LetterAnswer[];
  /** Whether this student can use the AI. */
  hasAi: boolean;
  onAnswers: (answers: LetterAnswer[]) => void;
  onUse: (paragraph: string) => void;
  /** Keeps an answer that was typed but not sent, before the student goes to another step. */
  pending: { current: (() => void) | null };
}) {
  const { letter: t, cv: { rephrase: ai } } = useCopy().training;
  const page = useLanguage();
  const [talk, setTalk] = useState(IDLE);
  const [answer, setAnswer] = useState('');
  const asked = useRef(0);
  const boxRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const draftRef = useRef<HTMLHeadingElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const edits = useRef(new Map<string, string>());
  /** An answer by hand moves the focus to the next question. */
  const shouldFocus = useRef(false);

  // Without AI, or once it has stopped for this student, the page asks its own questions.
  const isAlone = !hasAi || talk.failure === 'disabled' || talk.failure === 'budget_exceeded';
  const next = LETTER_TOPICS[section].find((topic) => !answers.some(({ about }) => about === topic)) ?? null;
  const about = isAlone ? next : talk.about;
  const own = t.questions[section] as Record<string, string>;
  const question = isAlone ? next && own[next] : talk.question ?? (talk.about && own[talk.about]);
  const hasFacts = answers.some((each) => each.answer.trim());
  const isFull = answers.length >= MAX_ANSWERS;

  useEffect(() => () => {
    asked.current += 1; // an answer that comes later is ignored
  }, []);
  // Not while the student writes somewhere else: the next letters would land here.
  const isElsewhere = () => document.activeElement !== document.body && !boxRef.current?.contains(document.activeElement);
  useEffect(() => {
    if (talk.about && !talk.isWorking && !isElsewhere()) answerRef.current?.focus();
  }, [talk.about, talk.question, talk.isWorking]);
  useEffect(() => {
    if (talk.paragraph && !isElsewhere()) draftRef.current?.focus();
  }, [talk.paragraph]);
  useEffect(() => {
    if (talk.isDone && !isElsewhere()) doneRef.current?.focus();
  }, [talk.isDone]);
  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    (answerRef.current ?? doneRef.current ?? titleRef.current)?.focus();
  }, [answers.length]);

  const send = async (said: LetterAnswer[], write: boolean) => {
    asked.current += 1;
    const turn = asked.current;
    titleRef.current?.focus(); // the pressed button may go away
    setTalk((now) => ({ ...now, isWorking: true, isLast: write, isUnseen: false, isDone: false, paragraph: null, failure: null }));
    const result = await interviewForLetter(application, { section, language, ask_in: page, answers: said, write }, authHeaders()).catch(() => FAILED);
    if (asked.current !== turn) return;
    setTalk({
      isWorking: false, isLast: write, isUnseen: isElsewhere(),
      question: result.question, about: result.about, paragraph: result.paragraph, failure: result.fallback_reason,
      isDone: !result.about && !result.paragraph && !result.fallback_reason,
    });
  };
  const withReply = (words: string) => (question && about ? [...answers, { about, question, answer: words.trim() }] : answers);
  const reply = (words: string, write = false) => {
    const said = withReply(words);
    setAnswer('');
    const isLast = said.length >= MAX_ANSWERS && !write;
    shouldFocus.current = isAlone || isLast;
    onAnswers(said);
    if (isAlone) return;
    if (isLast) setTalk(IDLE);
    else void send(said, write);
  };
  useEffect(() => {
    pending.current = () => {
      const isNew = Boolean(answer.trim()) && !talk.isWorking;
      if (!isNew && !edits.current.size) return;
      onAnswers((isNew ? withReply(answer) : answers).map((each) => ({ ...each, answer: edits.current.get(each.about)?.trim() ?? each.answer })));
    };
    return () => {
      pending.current = null;
    };
  });
  const again = () => {
    if (talk.failure === 'no_facts') {
      edits.current.clear();
      onAnswers([]);
      void send([], false);
    } else void send(answers, talk.failure ? talk.isLast : true);
  };
  const restart = () => {
    if (!window.confirm(t.confirmRestart)) return;
    asked.current += 1;
    setTalk(IDLE);
    setAnswer('');
    edits.current.clear();
    onAnswers([]);
    titleRef.current?.focus();
  };

  const { isWorking, paragraph, failure } = talk;
  const isAsking = Boolean(question && !paragraph && (isAlone || !failure));
  const given = answers.filter((each) => each.answer.trim());
  return (
    <section className="letter-answers" ref={boxRef} aria-labelledby="letter-answers">
      <h3 id="letter-answers" ref={titleRef} tabIndex={-1}>{t.answers}</h3>
      {given.length > 0 && (
        <ul className="letter-given">
          {given.map((each) => (
            <Given
              key={each.about}
              given={each}
              onEdit={(words) => (words === null ? edits.current.delete(each.about) : edits.current.set(each.about, words))}
              onChange={(words) => onAnswers(answers.map((one) => (one.about === each.about ? { ...one, answer: words } : one)))}
            />
          ))}
        </ul>
      )}
      {hasAi && !paragraph && !isAlone && (!isFull || hasFacts) && (
        <div className="letter-notice">
          {!isAsking && !answers.length && <p>{t.hint}</p>}
          <p className="applications-small">{t.notice}</p>
          <p className="applications-small">{t.rules}</p>
        </div>
      )}
      {failure && <p role="alert">{ai.failures[failure]}</p>}
      {isAsking && question ? (
        <form
          className="letter-question"
          key={about}
          onSubmit={(event) => {
            event.preventDefault();
            if (!isWorking && answer.trim()) reply(answer);
          }}
        >
          <p id="letter-question-progress" className="applications-small">{ai.interview.progress(Math.min(answers.length + 1, MAX_ANSWERS))}</p>
          <AnswerField label={question} value={answer} onChange={setAnswer} fieldRef={answerRef} readOnly={isWorking} describedBy="letter-question-progress" />
          <div className="training-buttons">
            <button type="submit" className="applications-button" disabled={isWorking || !answer.trim()}>{ai.continue}</button>
            <button type="button" className="applications-quiet" disabled={isWorking} onClick={() => reply('')}>{ai.skip}</button>
            {!isAlone && (hasFacts || answer.trim()) && (
              <button type="button" className="applications-quiet" disabled={isWorking} onClick={() => (answer.trim() ? reply(answer, true) : void send(answers, true))}>
                {ai.interview.write}
              </button>
            )}
          </div>
        </form>
      ) : isAlone ? <p>{!hasAi && `${t.writingOff} `}{t.nowWrite}</p> : paragraph ? (
        <div className="letter-draft">
          <h4 ref={draftRef} tabIndex={-1}><Sparkles aria-hidden="true" />{t.draft}</h4>
          <p className="training-check">{t.draftCheck}</p>
          <p className="letter-paragraph" lang={language === page ? undefined : language}>{paragraph}</p>
          <div className="training-buttons">
            <button
              type="button"
              className="applications-button primary"
              onClick={() => {
                setTalk(IDLE);
                onUse(paragraph);
              }}
            >
              {t.use}
            </button>
            <button type="button" className="applications-quiet" onClick={again}>{ai.again}</button>
          </div>
        </div>
      ) : failure ? (
        CAN_TRY_AGAIN.includes(failure) && <button type="button" className="applications-button" onClick={again}>{ai.again}</button>
      ) : !isWorking && (isFull || talk.isDone) ? (
        <>
          <p ref={doneRef} tabIndex={-1}>{t.sectionDone}</p>
          {hasFacts && <button type="button" className="applications-button" onClick={() => void send(answers, true)}>{t.write}</button>}
        </>
      ) : !isWorking && (
        <div className="training-buttons">
          <button type="button" className="applications-button" onClick={() => void send(answers, false)}>{answers.length ? t.goOn : ai.interview.start}</button>
          {hasFacts && <button type="button" className="applications-quiet" onClick={() => void send(answers, true)}>{ai.interview.write}</button>}
        </div>
      )}
      <p role="status" className="applications-status">{isWorking ? ai.working : talk.isUnseen && !failure && ai.ready}</p>
      {answers.length > 0 && !isWorking && <button type="button" className="applications-quiet letter-restart" onClick={restart}>{t.restart}</button>}
    </section>
  );
}
