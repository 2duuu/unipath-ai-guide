/** The CV, one step at a time. Contract: "Page /cv-and-letter-training/cv" in docs/decisions/0028-cv-and-letter-training.md */
import { useEffect, useRef, useState } from 'react';
import { Check, Lightbulb } from 'lucide-react';
import { ContactFields, Entries } from '@/components/training/CvFields';
import { CvPreview } from '@/components/training/CvPreview';
import { SaveState } from '@/components/training/Saving';
import { useCopy } from '@/i18n';
import { isWritten, writtenSections } from '@/lib/cv';
import { saveNow, textsOf, type TrainingState } from '@/lib/training';
import { CV_PARTS, CV_SECTIONS, type CvSection } from '@/services/training';

const STEPS = [...CV_PARTS, 'preview'] as const;
type Step = (typeof STEPS)[number];
const isSection = (step: Step): step is CvSection => (CV_SECTIONS as readonly string[]).includes(step);

/** Where the student goes on. */
function firstStep(state: TrainingState): Step {
  const texts = textsOf(state);
  if (!CV_PARTS.some((part) => isWritten(texts[part]))) return 'contact';
  const written = writtenSections(texts);
  return CV_SECTIONS.find((section) => !written.includes(section)) ?? 'preview';
}

export function CvSteps({ state, onDeleted }: { state: TrainingState; onDeleted: () => void }) {
  const { general, cv: t } = useCopy().training;
  const [step, setStep] = useState<Step>(() => firstStep(state));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const written = writtenSections(textsOf(state));
  const index = STEPS.indexOf(step);

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    headingRef.current?.focus();
  });

  const go = (next: Step) => {
    saveNow();
    shouldFocus.current = true;
    setStep(next);
  };

  return (
    <>
      <nav aria-label={t.stepsLabel} className="training-steps">
        <ol>
          {STEPS.map((each, at) => {
            const isDone = isSection(each) && written.includes(each);
            return (
              <li key={each}>
                <button
                  type="button"
                  className={isDone ? 'written' : undefined}
                  aria-current={each === step ? 'step' : undefined}
                  aria-label={isDone ? t.written(t.steps[each]) : t.steps[each]}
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
      <section className="training-step" aria-labelledby="cv-step">
        <p className="applications-small">{t.stepOf(index + 1, STEPS.length)}</p>
        <div className="training-step-title">
          <h2 id="cv-step" ref={headingRef} tabIndex={-1}>{t.steps[step]}</h2>
          {step !== 'preview' && <SaveState part={step} state={state} />}
        </div>
        {step === 'contact' && <ContactFields content={state.cv.contact.text} />}
        {isSection(step) && (
          <div className="training-section">
            <aside className="training-tips" aria-labelledby="cv-tips">
              <h3 id="cv-tips"><Lightbulb aria-hidden="true" />{t.tipsTitle}</h3>
              <ul>{t.tips[step].map((tip) => <li key={tip}>{tip}</li>)}</ul>
              <p className="training-example"><strong>{t.exampleTitle}</strong> <span>{t.examples[step]}</span></p>
              <p className="applications-small">{general}</p>
            </aside>
            <div>
              <Entries key={step} section={step} content={state.cv[step].text} onLost={() => { shouldFocus.current = true; }} />
            </div>
          </div>
        )}
        {step === 'preview' && <CvPreview state={state} onOpen={go} onDeleted={() => { shouldFocus.current = true; onDeleted(); }} />}
        <div className="training-buttons training-move">
          {index > 0 && <button type="button" className="applications-button" onClick={() => go(STEPS[index - 1])}>{t.back}</button>}
          {index < STEPS.length - 1 && <button type="button" className="applications-button primary" onClick={() => go(STEPS[index + 1])}>{t.next}</button>}
        </div>
      </section>
    </>
  );
}
