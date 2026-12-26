/** The CV, one step at a time. Contract: "Page /cv-and-letter-training/cv" in docs/decisions/0028-cv-and-letter-training.md, and 0029 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { ContactFields, Entries } from '@/components/training/CvFields';
import { Points, Tips } from '@/components/training/CvHelp';
import { CvPreview } from '@/components/training/CvPreview';
import { LiveCv, LiveCvDialog } from '@/components/training/LiveCv';
import { SaveState } from '@/components/training/Saving';
import { useCopy, type Language } from '@/i18n';
import { COUNTED_SECTIONS, entriesOf, isWritten, writtenSections } from '@/lib/cv';
import { openedAt, saveNow, textsOf, type Opened, type TrainingState } from '@/lib/training';
import { CV_SECTIONS, CV_TEXTS, type CvSection, type CvText } from '@/services/training';

const STEPS = [...CV_TEXTS, 'preview'] as const;
type Step = (typeof STEPS)[number];
const START: Opened = { index: 0, focus: null };
const isSection = (step: Step): step is CvSection => (CV_SECTIONS as readonly string[]).includes(step);

/** Where the student goes on. */
function firstStep(state: TrainingState): Step {
  const texts = textsOf(state);
  if (!CV_TEXTS.some((part) => isWritten(texts[part]))) return 'contact';
  const written = writtenSections(texts);
  return COUNTED_SECTIONS.find((section) => !written.includes(section)) ?? 'preview';
}

export function CvSteps({ state, titles, onTitles, onDeleted }: {
  state: TrainingState;
  titles: Language;
  onTitles: (language: Language) => void;
  onDeleted: () => void;
}) {
  const { cv: t } = useCopy().training;
  const [step, setStep] = useState<Step>(() => firstStep(state));
  const [opened, setOpened] = useState(START);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useRef(false);
  const texts = textsOf(state);
  const written = writtenSections(texts);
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
    setOpened(START);
  };
  /** Opens an entry with the focus in a field, wherever it is. */
  const edit = (part: CvText, entry: number, field?: string) => {
    saveNow();
    shouldFocus.current = false;
    setStep(part);
    setOpened(part === 'contact' ? { index: 0, focus: 'name' } : openedAt(part, entriesOf(texts[part]), entry, field));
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
      <div className={step === 'preview' ? undefined : 'training-beside'}>
        <section className="training-step" aria-labelledby="cv-step">
          <p className="applications-small">{t.stepOf(index + 1, STEPS.length)}</p>
          <div className="training-step-title">
            <h2 id="cv-step" ref={headingRef} tabIndex={-1}>{t.steps[step]}</h2>
            <SaveState part={step === 'preview' ? 'layout' : step} state={state} />
            {step !== 'preview' && <LiveCvDialog state={state} titles={titles} onEdit={edit} />}
          </div>
          {step === 'contact' && <ContactFields content={texts.contact} opened={opened} />}
          {isSection(step) && (
            <Fragment key={step}>
              <Tips section={step} content={texts[step]} />
              <Entries section={step} content={texts[step]} titles={titles} opened={opened} onOpen={setOpened} onLost={() => { shouldFocus.current = true; }} />
              <Points section={step} content={texts[step]} onOpen={(entry, field) => edit(step, entry, field)} />
            </Fragment>
          )}
          {step === 'preview' && <CvPreview state={state} titles={titles} onTitles={onTitles} onOpen={go} onDeleted={onDeleted} />}
          <div className="training-buttons training-move">
            {index > 0 && <button type="button" className="applications-button" onClick={() => go(STEPS[index - 1])}>{t.back}</button>}
            {index < STEPS.length - 1 && <button type="button" className="applications-button primary" onClick={() => go(STEPS[index + 1])}>{t.next}</button>}
          </div>
        </section>
        {step !== 'preview' && <LiveCv state={state} titles={titles} onEdit={edit} />}
      </div>
    </>
  );
}
