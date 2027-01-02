/** A letter, one step at a time. Contract: "The letter" in docs/decisions/0033-motivation-letter.md, and 0041 */
import { useEffect, useId, useRef, useState } from 'react';
import { CopyBox } from '@/components/training/CopyBox';
import { LetterDetails } from '@/components/training/LetterDetails';
import { LetterPreview } from '@/components/training/LetterPreview';
import { LetterProgress } from '@/components/training/LetterProgress';
import { LetterSection } from '@/components/training/LetterSection';
import { SaveState } from '@/components/training/Saving';
import { StepList } from '@/components/training/StepList';
import { WholeLetter } from '@/components/training/WholeLetter';
import { useLetterWriting } from '@/hooks/use-letter-writing';
import { LANGUAGES, useCopy, type Language } from '@/i18n';
import { canBeCopied, isBlankText, isEmptyLetter, isStarted, writtenParts, type LetterContents } from '@/lib/letter';
import { isUnsaved, letterOf, letterPlace, partState, saveNow, startFrom, thisVisit, writePart, type Place, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { LETTER_SECTIONS, type LetterPart, type LetterSection as Section } from '@/services/training';

const STEPS = [...LETTER_SECTIONS, 'letter', 'details', 'preview'] as const;
type Step = (typeof STEPS)[number];
/** Where a letter opens. */
const firstStep = (letter: LetterContents): Step => {
  const blank = LETTER_SECTIONS.find((section) => isBlankText(letter[section]));
  if (!blank) return 'preview';
  return LETTER_SECTIONS.every((section) => isStarted(letter[section])) ? 'letter' : blank;
};
const isSection = (step: Step): step is Section => (LETTER_SECTIONS as readonly string[]).includes(step);

/** What is not saved first, then what was. */
const rankOf = (state: TrainingState, place: Place) => {
  const part = partState(state, place);
  return isUnsaved(place, part) ? 2 : Number(part.isTouched);
};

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
  const [step, setStep] = useState(() => firstStep(letter));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const writing = useLetterWriting(application.id, letter, state.isDeleting);
  const hasAi = state.canEdit === true && state.rephrase;
  const languageId = useId();
  const index = STEPS.indexOf(step);
  // "Your letter" has the texts of all sections: the one that is not saved yet says how it goes.
  const placesOf = (sections: readonly Section[]) => sections.map((section) => letterPlace(application.id, section));
  const shown = step === 'letter'
    ? placesOf(LETTER_SECTIONS).sort((one, other) => rankOf(state, other) - rankOf(state, one))[0]
    : letterPlace(application.id, step === 'preview' ? 'details' : step);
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
    if (next === step) return headingRef.current?.focus();
    pending.current?.();
    saveNow();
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
          texts={t.copy}
          sources={sources}
          page="letter"
          copyFrom={(from) => startFrom(application.id, from)}
          onCopied={() => {
            shouldFocus.current = true;
            setStep('opening');
          }}
        />
      )}
      <StepList
        label={t.stepsLabel}
        steps={STEPS}
        names={t.steps}
        open={step}
        isWritten={(each) => isSection(each) && written.includes(each)}
        onOpen={go}
      />
      <section className="training-step" aria-labelledby="letter-step">
        <p className="applications-small">{cv.stepOf(index + 1, STEPS.length)}</p>
        <div className="training-step-title">
          <h2 id="letter-step" ref={headingRef} tabIndex={-1}>{t.steps[step]}</h2>
          <SaveState part={shown} state={state} />
        </div>
        {isSection(step) && (
          <LetterSection
            key={step}
            application={application.id}
            section={step}
            content={letter[step]}
            language={letter.details.language}
            hasAi={hasAi}
            pending={pending}
          />
        )}
        {step === 'letter' && <WholeLetter application={application.id} letter={letter} hasAi={hasAi} writing={writing} onOpen={go} />}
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
