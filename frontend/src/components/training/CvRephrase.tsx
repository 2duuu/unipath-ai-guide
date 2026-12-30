/** Rephrasing with AI, and an interview, only when the student asks for it. Contract: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md, and 0032 */
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { useCopy, useLanguage, type Language } from '@/i18n';
import { anyOf } from '@/i18n/format';
import { withoutControls } from '@/lib/cv';
import { useTraining } from '@/lib/training';
import { authHeaders } from '@/services/api';
import {
  interviewEntry, rephraseEntry, type CvSection, type InterviewAnswer, type InterviewTopic, type RephraseAnswer, type RephraseFailure,
} from '@/services/training';

const MAX_ANSWER = 500;
/** After these, the answers are still of use. */
const KEEPS_ANSWERS: readonly RephraseFailure[] = ['provider_unavailable', 'invalid_output'];
const CAN_TRY_AGAIN: readonly RephraseFailure[] = [...KEEPS_ANSWERS, 'no_facts'];

/** In an interview, each answer says what it is about. */
type Answer = RephraseAnswer & { about?: InterviewTopic };

interface Talk {
  isInterview: boolean;
  /** The student wants the versions now. */
  isLast: boolean;
  answers: Answer[];
  /** Which question is open. */
  number: number;
  isWorking: boolean;
  /** It came while the student was writing somewhere else. */
  isUnseen: boolean;
  question: string | null;
  /** In an interview, what the question is about. Without a question of the AI, the page asks its own. */
  topic: InterviewTopic | null;
  suggestions: string[];
  failure: RephraseFailure | null;
}
const START: Talk = {
  isInterview: false, isLast: false, answers: [], number: 1, isWorking: false, isUnseen: false, question: null, topic: null, suggestions: [], failure: null,
};
const FAILED = { about: null, question: null, suggestions: [], fallback_reason: 'provider_unavailable' } as const;

interface Props {
  section: CvSection;
  title: string;
  text: string;
  /** The language the student writes in. */
  language: Language;
  /** The same, if it is not the one of the page. */
  lang?: Language;
  onUse: (text: string) => void;
  /** The focus goes back to the text. */
  onReturn: () => void;
}

export function Rephrase(props: Props) {
  const { canEdit, rephrase } = useTraining();
  if (!canEdit || !rephrase || !(props.title + props.text).trim()) return null;
  return <Helper {...props} services={rephrase.services} />;
}

function Helper({ section, title, text, language, lang, onUse, onReturn, services }: Props & { services: string[] }) {
  const { meta, training: { cv: { rephrase: t } } } = useCopy();
  const page = useLanguage();
  const [talk, setTalk] = useState(START);
  const [answer, setAnswer] = useState('');
  const [used, setUsed] = useState<{ before: string; after: string } | null>(null);
  const [about, setAbout] = useState({ title, text });
  const asked = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLElement>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);

  const isInterview = useRef(false);

  // What was said about another text no longer fits. An open interview goes on, with the entry as it is then.
  if (about.title !== title || about.text !== text) {
    setAbout({ title, text });
    if (!talk.isInterview || talk.suggestions.length || (talk.failure && !KEEPS_ANSWERS.includes(talk.failure))) setTalk(START);
    if (used && used.after !== text) setUsed(null);
  }
  useEffect(() => () => {
    if (!isInterview.current) asked.current += 1; // an answer that comes later is ignored
  }, [title, text]);
  useEffect(() => () => {
    asked.current += 1;
  }, []);
  // Not while the student writes somewhere else: the next letters would land here.
  const isElsewhere = () => document.activeElement !== document.body && !boxRef.current?.contains(document.activeElement);
  useEffect(() => {
    if ((talk.question || talk.topic) && !talk.isWorking && !isElsewhere()) answerRef.current?.focus();
  }, [talk.question, talk.topic, talk.isWorking]);
  useEffect(() => {
    if (talk.suggestions.length && !isElsewhere()) titleRef.current?.focus();
  }, [talk.suggestions]);
  useEffect(() => {
    if (used) undoRef.current?.focus();
  }, [used]);

  const send = async (next: Pick<Talk, 'isInterview' | 'isLast' | 'answers'>) => {
    asked.current += 1;
    const own = asked.current;
    isInterview.current = next.isInterview;
    titleRef.current?.focus(); // the pressed button may go away
    setTalk((now) => ({ ...now, ...next, isWorking: true, isUnseen: false, suggestions: [], failure: null }));
    const entry = { section, title, text, language };
    const result = await (next.isInterview
      ? interviewEntry({ ...entry, ask_in: page, answers: next.answers as InterviewAnswer[], write: next.isLast }, authHeaders())
      : rephraseEntry({ ...entry, answers: next.answers }, authHeaders()).then((rephrased) => ({ ...rephrased, about: null }))
    ).catch(() => FAILED);
    if (asked.current !== own) return;
    setAnswer('');
    setTalk({
      ...next,
      number: next.answers.length + 1,
      isWorking: false,
      isUnseen: isElsewhere(),
      question: result.question,
      topic: result.about,
      suggestions: [...result.suggestions],
      failure: result.fallback_reason,
    });
  };
  const question = talk.question ?? (talk.topic && t.interview.questions[talk.topic]);
  const reply = (words: string, isLast = false) => {
    const answered = { question: question ?? '', answer: words.trim(), ...(talk.topic && { about: talk.topic }) };
    void send({ ...talk, isLast, answers: [...talk.answers, answered] });
  };
  const start = (asInterview: boolean) => void send({ isInterview: asInterview, isLast: false, answers: [] });
  const again = () => {
    if (talk.failure === 'no_facts') start(true);
    else if (talk.failure) void send(talk);
    else if (talk.isInterview) void send({ ...talk, isLast: true });
    else start(false);
  };
  const writeNow = () => (answer.trim() ? reply(answer, true) : void send({ ...talk, isLast: true }));
  const choose = (suggestion: string) => {
    onUse(suggestion);
    // After several versions, the way back still leads to what the student wrote.
    setUsed({ before: used?.before ?? text, after: suggestion });
  };
  const undo = () => {
    if (!used) return;
    onUse(used.before);
    onReturn();
  };

  const { isWorking, isUnseen, suggestions, failure } = talk;
  const said = talk.answers.filter((each) => each.answer);
  const hasFacts = said.length > 0 || [text, answer].some((each) => each.trim());
  return (
    <section className="training-rephrase" ref={boxRef} aria-labelledby="cv-rephrase">
      <h4 id="cv-rephrase" ref={titleRef} tabIndex={-1}><Sparkles aria-hidden="true" />{t.title}</h4>
      {used && <button type="button" className="applications-quiet" ref={undoRef} onClick={undo}>{t.undo}</button>}
      {!suggestions.length && <p className="applications-small">{t.notice(anyOf(services, meta.locale))}</p>}
      {suggestions.length > 0 ? (
        <>
          <p className="training-check">{t.check}</p>
          <ul className="training-suggestions">
            {suggestions.map((suggestion, index) => (
              <li key={suggestion}>
                <p id={`cv-suggestion-${index}`} lang={lang}>{suggestion}</p>
                <button type="button" className="applications-button" aria-describedby={`cv-suggestion-${index}`} onClick={() => choose(suggestion)}>{t.use}</button>
              </li>
            ))}
          </ul>
          <button type="button" className="applications-quiet" onClick={again}>{t.again}</button>
        </>
      ) : question ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!isWorking && answer.trim()) reply(answer);
          }}
        >
          {talk.isInterview && <p id="cv-interview-progress" className="applications-small">{t.interview.progress(talk.number)}</p>}
          <Field label={<span lang={talk.isInterview ? undefined : lang}>{question}</span>}>
            {(field) => (
              <textarea
                {...field}
                aria-describedby={talk.isInterview ? 'cv-interview-progress' : undefined}
                ref={answerRef}
                rows={2}
                autoComplete="off"
                maxLength={MAX_ANSWER}
                readOnly={isWorking}
                value={answer}
                onChange={(event) => setAnswer(withoutControls(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }}
              />
            )}
          </Field>
          <div className="training-buttons">
            <button type="submit" className="applications-button" disabled={isWorking || !answer.trim()}>{t.continue}</button>
            <button type="button" className="applications-quiet" disabled={isWorking} onClick={() => reply('')}>{t.skip}</button>
            {talk.isInterview && hasFacts && <button type="button" className="applications-quiet" disabled={isWorking} onClick={writeNow}>{t.interview.write}</button>}
          </div>
        </form>
      ) : !failure && (
        <>
          <p>{t.interview.hint}</p>
          <div className="training-buttons">
            <button type="button" className="applications-button" disabled={isWorking} onClick={() => start(true)}>{t.interview.start}</button>
            {text.trim() && <button type="button" className="applications-button" disabled={isWorking} onClick={() => start(false)}>{t.start}</button>}
          </div>
        </>
      )}
      <p role="status" className="applications-status">{isWorking ? t.working : isUnseen && !failure && t.ready}</p>
      {failure && (
        <>
          <p role="alert">{t.failures[failure]}</p>
          {!CAN_TRY_AGAIN.includes(failure) && said.length > 0 && (
            <>
              <p className="applications-small">{t.interview.answers}</p>
              <ul className="training-said">{said.map(({ question: asked, answer: words }) => <li key={asked}>{words}</li>)}</ul>
            </>
          )}
          {CAN_TRY_AGAIN.includes(failure) && <button type="button" className="applications-button" onClick={again}>{t.again}</button>}
        </>
      )}
    </section>
  );
}
