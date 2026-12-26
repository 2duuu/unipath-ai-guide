/** The CV as it will be in the PDF. Contract: "Preview and PDF" in docs/decisions/0028-cv-and-letter-training.md, and "Order and design" in 0029 */
import { useId, useState } from 'react';
import { Download } from 'lucide-react';
import { CvLook } from '@/components/training/CvLook';
import { CvPaper } from '@/components/training/CvPaper';
import { useCvPages } from '@/hooks/useCvPages';
import { LANGUAGES, dictionaries, useCopy, type Language } from '@/i18n';
import { COUNTED_SECTIONS, cvView, isEmptyView, missingCharacters, writtenSections } from '@/lib/cv';
import { deleteCv, layoutOf, textsOf, type TrainingState } from '@/lib/training';
import type { CvSection } from '@/services/training';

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
export function CvPreview({ state, titles, onTitles, onOpen, onDeleted }: {
  state: TrainingState;
  titles: Language;
  onTitles: (language: Language) => void;
  onOpen: ((section: CvSection) => void) | null;
  onDeleted: () => void;
}) {
  const { training: { cv: t } } = useCopy();
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const selectId = useId();
  const texts = textsOf(state);
  const layout = layoutOf(state);
  const view = cvView(texts, dictionaries[titles], layout.order);
  const pages = useCvPages(view, titles, layout);
  const isEmpty = isEmptyView(view);
  const written = writtenSections(texts);
  const notWritten = COUNTED_SECTIONS.filter((section) => !written.includes(section));
  const missing = missingCharacters(view);

  const makePdf = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      const { createCvPdf } = await import('@/lib/cvPdf');
      download(createCvPdf(view, titles, layout));
    } catch {
      setHasFailed(true);
    }
    setIsBusy(false);
  };
  const remove = async () => {
    if (state.isDeleting || !window.confirm(t.confirmDelete)) return;
    if (!(await deleteCv())) onDeleted();
  };

  return (
    <>
      {isEmpty ? <p className="applications-box">{t.empty}</p> : (
        <>
          <div className="training-pdf">
            <div className="applications-field">
              <label htmlFor={selectId}>{t.titlesIn}</label>
              <select id={selectId} value={titles} onChange={(event) => onTitles(event.target.value as Language)}>
                {LANGUAGES.map((each) => <option key={each} value={each}>{t.languageNames[each]}</option>)}
              </select>
            </div>
            <button type="button" className="applications-button primary" aria-disabled={isBusy} onClick={() => void makePdf()}>
              <Download aria-hidden="true" />{t.download}
            </button>
          </div>
          {missing.length > 0 && <p className="applications-alert">{t.missing(missing.join(' '))}</p>}
          {pages !== null && pages > 1 && <p className="training-forgotten">{t.tooLong(pages)}</p>}
          {onOpen && notWritten.length > 0 && (
            <p className="training-missing">
              {t.notWritten}{' '}
              {notWritten.map((section) => (
                <button key={section} type="button" className="applications-quiet" onClick={() => onOpen(section)}>{t.steps[section]}</button>
              ))}
            </p>
          )}
          <div className={onOpen ? 'training-preview' : undefined}>
            {onOpen && <CvLook view={view} language={titles} layout={layout} />}
            <article aria-label={t.steps.preview}><CvPaper view={view} language={titles} layout={layout} /></article>
          </div>
        </>
      )}
      {hasFailed && <p role="alert" className="applications-alert">{t.downloadFailed}</p>}
      {!isEmpty && <button type="button" className="applications-quiet" aria-disabled={state.isDeleting} onClick={() => void remove()}>{t.deleteAll}</button>}
    </>
  );
}
