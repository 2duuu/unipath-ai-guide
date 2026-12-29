/** The whole letter as in its PDF, and what to look at again. Contract: "Preview and PDF" in docs/decisions/0033-motivation-letter.md */
import { useState } from 'react';
import { CircleCheck, Download, Eye } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { LetterHistory } from '@/components/training/LetterHistory';
import { dictionaries, useCopy, useLanguage } from '@/i18n';
import { download } from '@/lib/download';
import { letterView, MAX_LIMIT, missingInLetter, nameOfProgram, writtenParts, type LetterContents } from '@/lib/letter';
import { checkLetter, isUnchanged, type Finding } from '@/lib/letterChecks';
import { deleteLetter, letterPlace, partState, writePart, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { LETTER_PARTS, type LetterDetails, type LetterPart } from '@/services/training';

function Limits({ content, onChange }: { content: LetterDetails; onChange: (change: Partial<LetterDetails>) => void }) {
  const { limit: t } = useCopy().training.letter;
  const numberOf = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 6);
    return Number(digits) ? Math.min(Number(digits), MAX_LIMIT) : null;
  };
  return (
    <fieldset className="letter-limits">
      <p className="applications-small">{t.hint}</p>
      <div>
        {(['min', 'max'] as const).map((name) => (
          <Field key={name} label={t[name]}>
            {(field) => (
              <input {...field} type="text" inputMode="numeric" autoComplete="off" value={content[name] ?? ''} onChange={(event) => onChange({ [name]: numberOf(event.target.value) })} />
            )}
          </Field>
        ))}
        <Field label={t.unit}>
          {(field) => (
            <select {...field} value={content.unit} onChange={(event) => onChange({ unit: event.target.value as LetterDetails['unit'] })}>
              {(['words', 'characters'] as const).map((unit) => <option key={unit} value={unit}>{t.units[unit]}</option>)}
            </select>
          )}
        </Field>
      </div>
    </fieldset>
  );
}

function Checks({ letter, findings, onOpen }: { letter: LetterContents; findings: Finding[]; onOpen: (part: LetterPart) => void }) {
  const { checks: t, steps } = useCopy().training.letter;
  const { min, max, language } = letter.details;
  const textOf = ({ rule, part, quote, count }: Finding) => {
    if (rule === 'missing') return t.missing(part ? steps[part] : '');
    if (rule === 'short') return t.short(count ?? 0, min ?? 0);
    if (rule === 'long') return t.long(count ?? 0, max ?? 0);
    if (rule === 'placeholder') return t.placeholder(quote);
    if (rule === 'university') return t.university(quote);
    return null;
  };
  const { own } = useCopy().training.letter;
  return (
    <section className="training-points" aria-labelledby="letter-checks">
      <h3 id="letter-checks">{t.title}</h3>
      <ul>
        {findings.map((finding, index) => {
          const { part } = finding;
          const text = textOf(finding) ?? own.general(finding.quote);
          return (
            <li key={index} className={part ? undefined : 'letter-whole'}>
              {part
                ? <button type="button" onClick={() => onOpen(part)}><Eye aria-hidden="true" /><span>{text}</span></button>
                : <><Eye aria-hidden="true" /><span>{text}</span></>}
            </li>
          );
        })}
        {!findings.length && <li className="good"><CircleCheck aria-hidden="true" /><span>{t.nothing}</span></li>}
      </ul>
      {language !== 'en' && <p className="applications-small">{t.onlyEnglish}</p>}
    </section>
  );
}

/** `onOpen` is null when the package does not include changes. */
export function LetterPreview({ state, application, letter, others, onOpen, onDeleted }: {
  state: TrainingState;
  application: Application;
  letter: LetterContents;
  /** The universities of the student's other applications. */
  others: string[];
  onOpen: ((part: LetterPart) => void) | null;
  onDeleted: () => void;
}) {
  const { letter: t, cv } = useCopy().training;
  const page = useLanguage();
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const { language } = letter.details;
  const view = letterView(letter, dictionaries[language]);
  const written = writtenParts(letter);
  const missing = missingInLetter(view);
  const unchanged = written.filter((section) => isUnchanged(letter[section].text, letter[section].draft));
  const revisions = LETTER_PARTS.map((part) => partState(state, letterPlace(application.id, part)).saved?.revision ?? '');
  const isSaved = revisions.some(Boolean);

  const makePdf = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      const { createLetterPdf } = await import('@/lib/letterPdf');
      download(createLetterPdf(view, language, dictionaries[language]), dictionaries[language].training.letter.fileName);
    } catch {
      setHasFailed(true);
    }
    setIsBusy(false);
  };
  const remove = async () => {
    if (state.isDeleting || !window.confirm(t.confirmDelete)) return;
    if (!(await deleteLetter(application.id))) onDeleted();
  };

  return (
    <>
      {!written.length ? <p className="applications-box">{t.empty}</p> : (
        <div className={onOpen ? 'letter-final' : undefined}>
          {onOpen && (
            <div>
              <Checks letter={letter} findings={checkLetter(letter, application.university_name, others)} onOpen={onOpen} />
              <Limits content={letter.details} onChange={(change) => writePart(letterPlace(application.id, 'details'), { ...letter.details, ...change })} />
            </div>
          )}
          <div>
            {unchanged.length > 0 && (
              <div className="letter-reminder">
                <p>{t.checks.unchanged(unchanged.map((section) => t.steps[section]).join(', '))}</p>
                {onOpen && (
                  <div className="training-buttons">
                    {unchanged.map((section) => <button key={section} type="button" className="applications-quiet" onClick={() => onOpen(section)}>{t.steps[section]}</button>)}
                  </div>
                )}
              </div>
            )}
            <p className="letter-rules">{t.rules}</p>
            <button type="button" className="applications-button primary" aria-disabled={isBusy} onClick={() => void makePdf()}>
              <Download aria-hidden="true" />{cv.download}
            </button>
            {hasFailed && <p role="alert" className="applications-alert">{cv.downloadFailed}</p>}
            {missing.length > 0 && <p className="applications-alert">{cv.missing(missing.join(' '))}</p>}
            <article className="training-paper letter-paper" aria-label={t.steps.preview} lang={language === page ? undefined : language}>
              {view.name && <p className="training-paper-name">{view.name}</p>}
              {view.contact && <p className="training-paper-aside">{view.contact}</p>}
              {view.about && <p className="letter-about">{view.about}</p>}
              {view.greeting && <p>{view.greeting}</p>}
              {view.sections.map(({ id, text }) => <p key={id}>{text}</p>)}
              {view.closing && <p>{view.closing}{view.signature && <><br />{view.signature}</>}</p>}
            </article>
          </div>
        </div>
      )}
      {isSaved && (
        <>
          <LetterHistory application={application.id} letter={nameOfProgram(application)} version={revisions.join()} />
          <button type="button" className="applications-quiet" aria-disabled={state.isDeleting} onClick={() => void remove()}>{t.delete}</button>
        </>
      )}
    </>
  );
}
