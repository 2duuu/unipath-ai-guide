/** What the student fills in for a recommendation letter. Contract: "One request" in docs/decisions/0034-recommendation-letter.md */
import { useRef } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { dictionaries, useCopy, useLanguage, type Language } from '@/i18n';
import { entriesOf, withoutControls } from '@/lib/cv';
import { countWords } from '@/lib/letterChecks';
import { DRAFT_TEXTS, FACT_TEXTS, MAX_DRAFT, MAX_FACT, MAX_LINE, MAX_MESSAGE, readyMessage } from '@/lib/recommendation';
import { letterPlace, recommendationOf, saveNow, textsOf, writePart, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import type { Recommendation, RecommendationPart } from '@/services/training';

interface StepProps {
  state: TrainingState;
  application: Application;
}

/** The part of this application, and how to change it. */
function usePart<P extends RecommendationPart>({ state, application }: StepProps, part: P) {
  const content = recommendationOf(state, application.id)[part];
  const write = (change: Partial<Recommendation[P]>) => writePart(letterPlace(application.id, part), { ...content, ...change });
  /** Only what is still empty. */
  const fill = (values: Partial<Recommendation[P]>) => {
    write(Object.fromEntries(Object.entries(values).filter(([key, value]) => value && !String(content[key as keyof Recommendation[P]]).trim())) as Partial<Recommendation[P]>);
    saveNow();
  };
  return { content, write, fill };
}

/** One field, of a line or, with `rows`, of several. */
function TextField({ label, hint, value, max, rows, language, autoComplete = 'off', type = 'text', onChange }: {
  label: string;
  hint?: string;
  value: string;
  max: number;
  rows?: number;
  /** Of what is written, when it is not that of the page. */
  language?: Language;
  autoComplete?: string;
  type?: 'text' | 'email';
  onChange: (value: string) => void;
}) {
  const page = useLanguage();
  const lang = language === page ? undefined : language;
  const change = (event: { target: { value: string } }) => onChange(withoutControls(event.target.value));
  return (
    <Field label={label} hint={hint}>
      {(field) => (rows
        ? <textarea {...field} rows={rows} lang={lang} maxLength={max} value={value} onChange={change} />
        : <input {...field} type={type} lang={lang} autoComplete={autoComplete} maxLength={max} value={value} onChange={change} />)}
    </Field>
  );
}

export function WhomToAsk(props: StepProps) {
  const { recommendation: t } = useCopy().training;
  const { content, write } = usePart(props, 'teacher');
  return (
    <>
      <div className="request-tips">
        <h3>{t.goodChoice}</h3>
        <ul>{t.choices.map((choice) => <li key={choice}>{choice}</li>)}</ul>
      </div>
      <div className="letter-details">
        {(['name', 'subject'] as const).map((name) => (
          <TextField key={name} label={t.teacher[name]} value={content[name]} max={MAX_LINE} onChange={(value) => write({ [name]: value })} />
        ))}
      </div>
      <TextField label={t.teacher.know} hint={t.onlyForYou} rows={4} value={content.know} max={MAX_FACT} onChange={(know) => write({ know })} />
    </>
  );
}

export function Facts(props: StepProps) {
  const { application, state } = props;
  const { recommendation: t, letter } = useCopy().training;
  const { content, write, fill } = usePart(props, 'facts');
  const [{ name, email }] = entriesOf(textsOf(state).contact);
  const { language } = recommendationOf(state, application.id).teacher;
  return (
    <>
      <p>{t.factsPurpose}</p>
      <div className="training-buttons letter-fill">
        <button type="button" className="applications-button" onClick={() => fill({ program: application.program_name, university: application.university_name })}>
          {letter.fillFromApplication}
        </button>
        {(name.trim() || email.trim()) && <button type="button" className="applications-button" onClick={() => fill({ name, email })}>{t.fillContact}</button>}
      </div>
      <div className="letter-details">
        {(['name', 'email', 'program', 'university', 'needed_by', 'send'] as const).map((each) => (
          <TextField
            key={each}
            label={t.facts[each]}
            value={content[each]}
            max={MAX_LINE}
            type={each === 'email' ? 'email' : 'text'}
            autoComplete={each === 'name' || each === 'email' ? each : 'off'}
            onChange={(value) => write({ [each]: value })}
          />
        ))}
      </div>
      <p className="applications-small request-hint">{t.factsHint}</p>
      {FACT_TEXTS.map((each) => (
        <TextField key={each} label={t.facts[each]} rows={4} language={language} value={content[each]} max={MAX_FACT} onChange={(value) => write({ [each]: value })} />
      ))}
    </>
  );
}

export function Message(props: StepProps) {
  const { application, state } = props;
  const { recommendation: t, letter } = useCopy().training;
  const page = useLanguage();
  const { content, write } = usePart(props, 'request');
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const own = recommendationOf(state, application.id);
  const { language } = own.teacher;
  return (
    <>
      <p>{t.requestPurpose}</p>
      {!content.text.trim() && (
        <div className="request-ready">
          <button
            type="button"
            className="applications-button"
            onClick={() => {
              write({ text: readyMessage(own, application, dictionaries[language]) });
              saveNow();
              fieldRef.current?.focus();
            }}
          >
            {t.ready}
          </button>
          <p className="applications-small">{t.readyHint}</p>
        </div>
      )}
      <div className="letter-text">
        <h3><label htmlFor="request-text">{t.steps.request}</label></h3>
        <textarea
          id="request-text"
          ref={fieldRef}
          rows={14}
          lang={language === page ? undefined : language}
          maxLength={MAX_MESSAGE}
          value={content.text}
          aria-describedby="request-words"
          onChange={(event) => write({ text: withoutControls(event.target.value) })}
        />
        <p id="request-words" className="applications-small">{letter.words(countWords(content.text))}</p>
      </div>
      <ul className="request-tips">{t.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
    </>
  );
}

export function Draft(props: StepProps) {
  const { recommendation: t } = useCopy().training;
  const { content, write, fill } = usePart(props, 'draft');
  const [contact] = entriesOf(textsOf(props.state).contact);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const line = (name: 'name' | 'position' | 'greeting' | 'closing') => (
    <TextField
      label={t.draft[name]}
      language={name === 'name' ? undefined : content.language}
      autoComplete={name === 'name' ? 'name' : 'off'}
      value={content[name]}
      max={MAX_LINE}
      onChange={(value) => write({ [name]: value })}
    />
  );
  return (
    <>
      <div className="request-before" role="note" aria-labelledby="request-before">
        <h3 id="request-before"><TriangleAlert aria-hidden="true" />{t.before}</h3>
        {t.beforeRules.map((rule) => <p key={rule}>{rule}</p>)}
      </div>
      <p>{t.voice}</p>
      {contact.name.trim() && !content.name.trim() && (
        <div className="training-buttons letter-fill">
          <button
            type="button"
            className="applications-button"
            onClick={() => {
              fill({ name: contact.name });
              fieldsRef.current?.querySelector('input')?.focus();
            }}
          >
            {t.fillName}
          </button>
        </div>
      )}
      <div ref={fieldsRef} className="letter-details">
        {line('name')}
        {line('position')}
        {line('greeting')}
      </div>
      {DRAFT_TEXTS.map((name) => (
        <TextField
          key={name}
          label={t.draft[name]}
          hint={t.questions[name]}
          rows={5}
          language={content.language}
          value={content[name]}
          max={MAX_DRAFT}
          onChange={(value) => write({ [name]: value })}
        />
      ))}
      <div className="letter-details">{line('closing')}</div>
    </>
  );
}
