/** Rephrasing with AI, only when the student asks for it. Contract: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md */
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { useCopy, type Language } from '@/i18n';
import { withoutControls } from '@/lib/cv';
import { useTraining } from '@/lib/training';
import { authHeaders } from '@/services/api';
import { rephraseEntry, type CvSection, type RephraseAnswer, type Rephrased, type RephraseFailure } from '@/services/training';

const MAX_ANSWER = 500;
const CAN_TRY_AGAIN: readonly RephraseFailure[] = ['provider_unavailable', 'invalid_output'];

interface Talk {
  answers: RephraseAnswer[];
  isWorking: boolean;
  /** It came while the student was writing somewhere else. */
  isUnseen: boolean;
  question: string | null;
  suggestions: string[];
  failure: RephraseFailure | null;
}
const START: Talk = { answers: [], isWorking: false, isUnseen: false, question: null, suggestions: [], failure: null };
const FAILED: Rephrased = { question: null, suggestions: [], fallback_reason: 'provider_unavailable' };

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
  if (!canEdit || !rephrase || !props.text.trim()) return null;
  return <Helper {...props} service={rephrase.service} />;
}

function Helper({ section, title, text, language, lang, onUse, onReturn, service }: Props & { service: string }) {
  const { rephrase: t } = useCopy().training.cv;
  const [talk, setTalk] = useState(START);
  const [answer, setAnswer] = useState('');
  const [used, setUsed] = useState<{ before: string; after: string } | null>(null);
  const [about, setAbout] = useState({ title, text });
  const asked = useRef(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLElement>(null);
  const answerRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);

  // What was said about another text no longer fits.
  if (about.title !== title || about.text !== text) {
    setAbout({ title, text });
    setTalk(START);
    if (used && used.after !== text) setUsed(null);
  }
  useEffect(() => () => {
    asked.current += 1; // an answer that comes later is ignored
  }, [title, text]);
  // Not while the student writes somewhere else: the next letters would land here.
  const isElsewhere = () => document.activeElement !== document.body && !boxRef.current?.contains(document.activeElement);
  useEffect(() => {
    if (talk.question && !talk.isWorking && !isElsewhere()) answerRef.current?.focus();
  }, [talk.question, talk.isWorking]);
  useEffect(() => {
    if (talk.suggestions.length && !isElsewhere()) titleRef.current?.focus();
  }, [talk.suggestions]);
  useEffect(() => {
    if (used) undoRef.current?.focus();
  }, [used]);

  const send = async (answers: RephraseAnswer[]) => {
    asked.current += 1;
    const own = asked.current;
    titleRef.current?.focus(); // the pressed button may go away
    setTalk((now) => ({ ...now, answers, isWorking: true, isUnseen: false, suggestions: [], failure: null }));
    const result = await rephraseEntry({ section, title, text, language, answers }, authHeaders()).catch(() => FAILED);
    if (asked.current !== own) return;
    setAnswer('');
    setTalk({ answers, isWorking: false, isUnseen: isElsewhere(), question: result.question, suggestions: result.suggestions, failure: result.fallback_reason });
  };
  const reply = (words: string) => void send([...talk.answers, { question: talk.question ?? '', answer: words.trim() }]);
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

  const { isWorking, isUnseen, question, suggestions, failure } = talk;
  return (
    <section className="training-rephrase" ref={boxRef} aria-labelledby="cv-rephrase">
      <h4 id="cv-rephrase" ref={titleRef} tabIndex={-1}><Sparkles aria-hidden="true" />{t.title}</h4>
      {used && <button type="button" className="applications-quiet" ref={undoRef} onClick={undo}>{t.undo}</button>}
      {!suggestions.length && <p className="applications-small">{t.notice(service)}</p>}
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
          <button type="button" className="applications-quiet" onClick={() => void send([])}>{t.again}</button>
        </>
      ) : question ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!isWorking && answer.trim()) reply(answer);
          }}
        >
          <Field label={<span lang={lang}>{question}</span>}>
            {(field) => (
              <input {...field} ref={answerRef} type="text" autoComplete="off" maxLength={MAX_ANSWER} readOnly={isWorking} value={answer} onChange={(event) => setAnswer(withoutControls(event.target.value))} />
            )}
          </Field>
          <div className="training-buttons">
            <button type="submit" className="applications-button" disabled={isWorking || !answer.trim()}>{t.continue}</button>
            <button type="button" className="applications-quiet" disabled={isWorking} onClick={() => reply('')}>{t.skip}</button>
          </div>
        </form>
      ) : !failure && <button type="button" className="applications-button" disabled={isWorking} onClick={() => void send([])}>{t.start}</button>}
      <p role="status" className="applications-status">{isWorking ? t.working : isUnseen && !failure && t.ready}</p>
      {failure && (
        <>
          <p role="alert">{t.failures[failure]}</p>
          {CAN_TRY_AGAIN.includes(failure) && <button type="button" className="applications-button" onClick={() => void send(talk.answers)}>{t.again}</button>}
        </>
      )}
    </section>
  );
}
