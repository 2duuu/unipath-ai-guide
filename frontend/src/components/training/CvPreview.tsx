/** The CV as it will be in the PDF. Contract: "Preview and PDF" in docs/decisions/0028-cv-and-letter-training.md */
import { useId, useState } from 'react';
import { Download } from 'lucide-react';
import { SignInLink } from '@/components/applications/Account';
import { LANGUAGES, dictionaries, useCopy, type Language } from '@/i18n';
import { cvView, isEmptyView, missingCharacters, writtenSections } from '@/lib/cv';
import { deleteCv, textsOf, type TrainingFailure, type TrainingState } from '@/lib/training';
import { CV_SECTIONS, type CvSection } from '@/services/training';

function download(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'CV.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** `onOpen` is null when the package does not include changes. */
export function CvPreview({ state, onOpen, onDeleted }: { state: TrainingState; onOpen: ((section: CvSection) => void) | null; onDeleted: () => void }) {
  const copy = useCopy();
  const { training: { cv: t }, applications: a } = copy;
  const [language, setLanguage] = useState<Language>('en');
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<TrainingFailure | 'pdf' | null>(null);
  const selectId = useId();
  const texts = textsOf(state);
  const view = cvView(texts, dictionaries[language]);
  const isEmpty = isEmptyView(view);
  const written = writtenSections(texts);
  const notWritten = CV_SECTIONS.filter((section) => !written.includes(section));
  const missing = missingCharacters(view);

  const makePdf = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setFailure(null);
    try {
      const { createCvPdf } = await import('@/lib/cvPdf');
      download(createCvPdf(view, language));
    } catch {
      setFailure('pdf');
    }
    setIsBusy(false);
  };
  const remove = async () => {
    if (isBusy || !window.confirm(t.confirmDelete)) return;
    setIsBusy(true);
    setFailure(null);
    const failed = await deleteCv();
    setIsBusy(false);
    setFailure(failed);
    if (!failed) onDeleted();
  };

  return (
    <>
      {isEmpty ? <p className="applications-box">{t.empty}</p> : (
        <>
          <div className="training-pdf">
            <div className="applications-field">
              <label htmlFor={selectId}>{t.titlesIn}</label>
              <select id={selectId} value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
                {LANGUAGES.map((each) => <option key={each} value={each}>{t.languageNames[each]}</option>)}
              </select>
            </div>
            <button type="button" className="applications-button primary" aria-disabled={isBusy} onClick={() => void makePdf()}>
              <Download aria-hidden="true" />{t.download}
            </button>
          </div>
          {missing.length > 0 && <p className="applications-alert">{t.missing(missing.join(' '))}</p>}
          {onOpen && notWritten.length > 0 && (
            <p className="training-missing">
              {t.notWritten}{' '}
              {notWritten.map((section) => (
                <button key={section} type="button" className="applications-quiet" onClick={() => onOpen(section)}>{t.steps[section]}</button>
              ))}
            </p>
          )}
          <article className="training-paper" aria-label={t.steps.preview}>
            {view.name && <p className="training-paper-name">{view.name}</p>}
            {view.contact && <p className="training-paper-aside">{view.contact}</p>}
            {view.sections.map(({ id, title, lines }) => (
              <section key={id}>
                <h3 lang={language}>{title}</h3>
                {lines.map((line, index) => (
                  <div key={index} className="training-paper-line">
                    <p>{line.title && <strong>{line.title}</strong>} {line.aside && <span className="training-paper-aside">{line.aside}</span>}</p>
                    {line.place && <p className="training-paper-aside">{line.place}</p>}
                    {line.details && <p className="training-paper-details">{line.details}</p>}
                  </div>
                ))}
              </section>
            ))}
          </article>
        </>
      )}
      {failure && (
        <p role="alert" className="applications-alert">
          {failure === 'pdf' ? t.downloadFailed : a.failures[failure]} {failure === 'signIn' && <SignInLink from="cv">{copy.nav.logIn}</SignInLink>}
        </p>
      )}
      {!isEmpty && <button type="button" className="applications-quiet" onClick={() => void remove()}>{t.deleteAll}</button>}
    </>
  );
}
