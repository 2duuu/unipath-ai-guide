/** A letter, one step at a time. Contract: "The letter" in docs/decisions/0033-motivation-letter.md */
import { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { SignInLink } from '@/components/applications/Account';
import { LetterDetails } from '@/components/training/LetterDetails';
import { LetterPreview } from '@/components/training/LetterPreview';
import { LetterProgress } from '@/components/training/LetterProgress';
import { LetterSection } from '@/components/training/LetterSection';
import { SaveState } from '@/components/training/Saving';
import { LANGUAGES, useCopy, type Language } from '@/i18n';
import { canBeCopied, isEmptyLetter, nameOfProgram, writtenParts } from '@/lib/letter';
import { letterOf, letterPlace, saveNow, startFrom, thisVisit, writePart, type TrainingFailure, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { LETTER_PARTS, LETTER_SECTIONS, type LetterPart, type LetterSection as Section } from '@/services/training';

const STEPS = [...LETTER_PARTS, 'preview'] as const;
type Step = (typeof STEPS)[number];
const isSection = (step: Step): step is Section => (LETTER_SECTIONS as readonly string[]).includes(step);

function CopyBox({ application, sources, onCopied }: { application: Application; sources: Application[]; onCopied: () => void }) {
  const copy = useCopy();
  const { copy: t } = copy.training.letter;
  const [from, setFrom] = useState(sources[0].id);
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<TrainingFailure | null>(null);
  const id = useId();
  const start = async () => {
    if (isBusy) return;
    setIsBusy(true);
    const failed = await startFrom(application.id, sources.some((each) => each.id === from) ? from : sources[0].id);
    setIsBusy(false);
    setFailure(failed);
    if (!failed) onCopied();
  };
  return (
    <section className="letter-copy" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <p className="applications-small">{t.hint}</p>
      <div className="letter-copy-choice">
        <div className="applications-field">
          <label htmlFor={id}>{t.which}</label>
          <select id={id} value={from} onChange={(event) => setFrom(Number(event.target.value))}>
            {sources.map((each) => <option key={each.id} value={each.id}>{nameOfProgram(each)}</option>)}
          </select>
        </div>
        <button type="button" className="applications-button" aria-disabled={isBusy} onClick={() => void start()}>{t.button}</button>
      </div>
      {failure && (
        <p role="alert" className="applications-alert">
          {copy.applications.failures[failure]} {failure === 'signIn' && <SignInLink from="letter">{copy.nav.logIn}</SignInLink>}
        </p>
      )}
    </section>
  );
}

/** Give it the application as its key. */
export function LetterSteps({ state, application, applications, onDeleted }: {
  state: TrainingState;
  application: Application;
  applications: Application[];
  onDeleted: () => void;
}) {
  const { cv, letter: t, progress } = useCopy().training;
  const letter = letterOf(state, application.id);
  const written = writtenParts(letter);
  const [step, setStep] = useState<Step>(() => LETTER_SECTIONS.find((section) => !written.includes(section)) ?? 'preview');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const languageId = useId();
  const index = STEPS.indexOf(step);
  const others = applications.filter(({ id }) => id !== application.id);
  const sources = isEmptyLetter(letter) ? others.filter(({ id }) => canBeCopied(letterOf(state, id))) : [];

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    headingRef.current?.focus();
  });

  // Also on the way to another page or letter, but not after signing out.
  useEffect(() => {
    const isSameVisit = thisVisit();
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the newest one is meant
      if (isSameVisit()) pending.current?.();
      saveNow();
    };
  }, []);

  const go = (next: Step) => {
    pending.current?.();
    saveNow();
    if (next === step) return headingRef.current?.focus();
    shouldFocus.current = true;
    setStep(next);
  };

  return (
    <>
      <div className="letter-top">
        <LetterProgress written={LETTER_SECTIONS.map((section) => written.includes(section))} />
        <div>
          <p className="letter-count">{progress(written.length, LETTER_SECTIONS.length)}</p>
          <div className="applications-field">
            <label htmlFor={languageId}>{t.language}</label>
            <select
              id={languageId}
              value={letter.details.language}
              onChange={(event) => {
                writePart(letterPlace(application.id, 'details'), { ...letter.details, language: event.target.value as Language });
                saveNow();
              }}
            >
              {LANGUAGES.map((each) => <option key={each} value={each}>{cv.languageNames[each]}</option>)}
            </select>
          </div>
        </div>
      </div>
      {sources.length > 0 && (
        <CopyBox
          application={application}
          sources={sources}
          onCopied={() => {
            shouldFocus.current = true;
            setStep('opening');
          }}
        />
      )}
      <nav aria-label={t.stepsLabel} className="training-steps letter-steps">
        <ol>
          {STEPS.map((each, at) => {
            const isDone = isSection(each) && written.includes(each);
            return (
              <li key={each}>
                <button
                  type="button"
                  className={isDone ? 'written' : undefined}
                  aria-current={each === step ? 'step' : undefined}
                  aria-label={isDone ? cv.written(t.steps[each]) : t.steps[each]}
                  onClick={() => go(each)}
                >
                  <span className="training-step-mark">{isDone ? <Check /> : at + 1}</span>
                  <span className="training-step-name">{t.steps[each]}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <section className="training-step" aria-labelledby="letter-step">
        <p className="applications-small">{cv.stepOf(index + 1, STEPS.length)}</p>
        <div className="training-step-title">
          <h2 id="letter-step" ref={headingRef} tabIndex={-1}>{t.steps[step]}</h2>
          <SaveState part={letterPlace(application.id, step === 'preview' ? 'details' : step)} state={state} />
        </div>
        {isSection(step) && (
          <LetterSection
            key={step}
            application={application.id}
            section={step}
            content={letter[step]}
            language={letter.details.language}
            service={state.canEdit ? state.rephrase?.service ?? null : null}
            pending={pending}
          />
        )}
        {step === 'details' && <LetterDetails application={application} content={letter.details} state={state} />}
        {step === 'preview' && (
          <LetterPreview
            state={state}
            application={application}
            letter={letter}
            others={others.map((each) => each.university_name)}
            onOpen={(part: LetterPart) => go(part)}
            onDeleted={onDeleted}
          />
        )}
        <div className="training-buttons training-move">
          {index > 0 && <button type="button" className="applications-button" onClick={() => go(STEPS[index - 1])}>{cv.back}</button>}
          {index < STEPS.length - 1 && <button type="button" className="applications-button primary" onClick={() => go(STEPS[index + 1])}>{cv.next}</button>}
        </div>
      </section>
    </>
  );
}
