/** One request, one step at a time. Contract: "One request" in docs/decisions/0034-recommendation-letter.md */
import { useEffect, useId, useRef, useState } from 'react';
import { CopyBox } from '@/components/training/CopyBox';
import { LetterProgress } from '@/components/training/LetterProgress';
import { Draft, Facts, Message, WhomToAsk } from '@/components/training/RecommendationFields';
import { RecommendationPreview } from '@/components/training/RecommendationPreview';
import { SaveState } from '@/components/training/Saving';
import { StepList } from '@/components/training/StepList';
import { useCopy, type Language } from '@/i18n';
import { canBeCopied, copiedParts, isPartWritten, isRequestStarted, PARTS_OF } from '@/lib/recommendation';
import { letterPlace, recommendationOf, saveNow, writePart, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import type { Recommendation, RecommendationPart, Teacher } from '@/services/training';

type Step = RecommendationPart | 'preview';
const FIELDS = { teacher: WhomToAsk, facts: Facts, request: Message, draft: Draft };
/** The first part that is not written, or the preview. */
const nextStep = (own: Recommendation): Step => PARTS_OF[own.teacher.way].find((part) => !isPartWritten(own, part)) ?? 'preview';

/** Give it the application as its key. */
export function RecommendationSteps({ state, application, applications, onDeleted }: {
  state: TrainingState;
  application: Application;
  applications: Application[];
  onDeleted: () => void;
}) {
  const { cv, letter, recommendation: t } = useCopy().training;
  const own = recommendationOf(state, application.id);
  const { way } = own.teacher;
  const parts = PARTS_OF[way];
  const steps: Step[] = [...parts, 'preview'];
  const written = parts.map((part) => isPartWritten(own, part));
  const [step, setStep] = useState<Step>(() => nextStep(own));
  // Another tab can have chosen the other way.
  const open = steps.includes(step) ? step : 'teacher';
  const index = steps.indexOf(open);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const languageId = useId();
  const others = applications.filter(({ id }) => id !== application.id);
  const sources = isRequestStarted(own) ? [] : others.filter(({ id }) => canBeCopied(recommendationOf(state, id)));
  const languagePart = way === 'draft' ? 'draft' : 'teacher';

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    headingRef.current?.focus();
  });
  useEffect(() => saveNow, []);

  const go = (next: Step) => {
    if (next === open) return headingRef.current?.focus();
    saveNow();
    shouldFocus.current = true;
    setStep(next);
  };
  const saveAtOnce = <P extends RecommendationPart>(part: P, change: Partial<Recommendation[P]>) => {
    writePart(letterPlace(application.id, part), { ...own[part], ...change });
    saveNow();
  };
  /** The focus stays on the choice, so that the arrow keys go on working. */
  const choose = (next: Teacher['way']) => {
    if (open !== 'preview' && !PARTS_OF[next].includes(open)) setStep('teacher');
    saveAtOnce('teacher', { way: next });
  };
  const copyFrom = async (from: number) => {
    const copied = copiedParts(own, recommendationOf(state, from));
    for (const [part, content] of Object.entries(copied)) writePart(letterPlace(application.id, part as RecommendationPart), content);
    saveNow();
    return null; // a failure to save is shown as for typed text
  };
  const Fields = open === 'preview' ? null : FIELDS[open];

  return (
    <>
      <div className="letter-top">
        <LetterProgress written={written} />
        <div>
          <p className="letter-count">{t.progress(written.filter(Boolean).length, parts.length)}</p>
          <fieldset className="request-ways">
            <legend>{t.who}</legend>
            {(['teacher', 'draft'] as const).map((each) => (
              <label key={each}>
                <input type="radio" name="request-way" checked={way === each} onChange={() => choose(each)} />
                <span>{t.ways[each]}</span>
              </label>
            ))}
          </fieldset>
          <div className="applications-field">
            <label htmlFor={languageId}>{way === 'draft' ? letter.language : t.language}</label>
            <select
              id={languageId}
              value={own[languagePart].language}
              onChange={(event) => saveAtOnce(languagePart, { language: event.target.value as Language })}
            >
              {(way === 'draft' ? ['en', 'ro'] as const : ['ro', 'en'] as const).map((each) => <option key={each} value={each}>{cv.languageNames[each]}</option>)}
            </select>
          </div>
        </div>
      </div>
      {sources.length > 0 && (
        <CopyBox texts={t.copy} sources={sources} page="recommendation" copyFrom={copyFrom} onCopied={() => {
          shouldFocus.current = true;
          setStep('teacher');
        }} />
      )}
      <StepList
        label={t.stepsLabel}
        steps={steps}
        names={t.steps}
        open={open}
        isWritten={(each) => each !== 'preview' && isPartWritten(own, each)}
        onOpen={go}
      />
      <section className="training-step" aria-labelledby="letter-step">
        <p className="applications-small">{cv.stepOf(index + 1, steps.length)}</p>
        <div className="training-step-title">
          <h2 id="letter-step" ref={headingRef} tabIndex={-1}>{t.steps[open]}</h2>
          <SaveState part={letterPlace(application.id, open === 'preview' ? 'teacher' : open)} state={state} />
        </div>
        {Fields
          ? <Fields state={state} application={application} />
          : (
            <RecommendationPreview
              key={way}
              state={state}
              application={application}
              others={others.map((each) => each.university_name)}
              onOpen={go}
              onDeleted={onDeleted}
            />
          )}
        <div className="training-buttons training-move">
          {index > 0 && <button type="button" className="applications-button" onClick={() => go(steps[index - 1])}>{cv.back}</button>}
          {index < steps.length - 1 && <button type="button" className="applications-button primary" onClick={() => go(steps[index + 1])}>{cv.next}</button>}
        </div>
      </section>
    </>
  );
}
