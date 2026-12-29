/** The message with the fact sheet, or the draft that the teacher signs. Contract: "Preview and PDF" in docs/decisions/0034-recommendation-letter.md */
import { useState } from 'react';
import { Copy as CopyIcon, Download } from 'lucide-react';
import { LookAgain } from '@/components/training/LookAgain';
import { dictionaries, useCopy, useLanguage } from '@/i18n';
import { download } from '@/lib/download';
import {
  checkRequest, draftText, draftView, isPartWritten, missingInDraft, missingInSheet, sheetView, type DraftView, type RequestFinding, type SheetView,
} from '@/lib/recommendation';
import { deleteRecommendation, hasSaved, recommendationOf, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { RECOMMENDATION_PARTS, type RecommendationDraft, type RecommendationPart } from '@/services/training';

function CopyButton({ text, children }: { text: string; children: string }) {
  const { recommendation: t } = useCopy().training;
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null);
  const copy = async () => {
    setResult(null);
    try {
      await navigator.clipboard.writeText(text); // some browsers have none
      setResult('copied');
    } catch {
      setResult('copyFailed');
    }
  };
  return (
    <>
      <button type="button" className="applications-button" onClick={() => void copy()}><CopyIcon aria-hidden="true" />{children}</button>
      <p role="status" className="request-copied">{result && t[result]}</p>
    </>
  );
}

function PdfButton({ missing, make, name }: { missing: string[]; make: () => Promise<Blob>; name: string }) {
  const { cv } = useCopy().training;
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const start = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      download(await make(), name);
    } catch {
      setHasFailed(true);
    }
    setIsBusy(false);
  };
  return (
    <>
      <button type="button" className="applications-button primary" aria-disabled={isBusy} onClick={() => void start()}><Download aria-hidden="true" />{cv.download}</button>
      {hasFailed && <p role="alert" className="applications-alert">{cv.downloadFailed}</p>}
      {missing.length > 0 && <p className="applications-alert">{cv.missing(missing.join(' '))}</p>}
    </>
  );
}

const Sheet = ({ view, lang }: { view: SheetView; lang?: string }) => (
  <article className="training-paper letter-paper" aria-label={view.title} lang={lang}>
    <p className="letter-about">{view.title}</p>
    {view.name && <p className="request-name">{view.name}</p>}
    {view.email && <p className="training-paper-aside">{view.email}</p>}
    {view.rows.length > 0 && <dl className="request-rows">{view.rows.map(({ title, text }) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>}
    {view.texts.map(({ title, text }) => (
      <section key={title}>
        <h4 className="training-paper-title">{title}</h4>
        <p>{text}</p>
      </section>
    ))}
  </article>
);

const Letter = ({ view, lang }: { view: DraftView; lang?: string }) => (
  <article className="training-paper letter-paper" aria-label={view.title} lang={lang}>
    <p className="letter-about">{view.title}</p>
    <p className="training-paper-aside">{view.about}</p>
    {view.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
    <div className="request-signature" aria-hidden="true" />
    {view.signedBy.map((text, index) => <p key={index} className="request-signed-by">{text}</p>)}
  </article>
);

/** `onOpen` is null when the package does not include changes. */
export function RecommendationPreview({ state, application, others, onOpen, onDeleted }: {
  state: TrainingState;
  application: Application;
  /** The universities of the student's other applications. */
  others: string[];
  onOpen: ((part: RecommendationPart) => void) | null;
  onDeleted: () => void;
}) {
  const { letter, recommendation: t } = useCopy().training;
  const page = useLanguage();
  const own = recommendationOf(state, application.id);
  const isDraft = own.teacher.way === 'draft';
  const { language } = isDraft ? own.draft : own.teacher;
  const lang = language === page ? undefined : language;
  const copy = dictionaries[language];
  const has = (part: RecommendationPart) => isPartWritten(own, part);
  const sheet = sheetView(own, copy);
  const draft = draftView(own, application, copy);

  const textOf = ({ rule, part, quote }: RequestFinding) => {
    if (rule === 'part') return t.missing(t.steps[part]);
    if (rule === 'text') return t.notWritten(t.draft[quote as keyof Omit<RecommendationDraft, 'language'>]);
    return rule === 'gap' ? letter.checks.placeholder(quote) : letter.checks.university(quote);
  };
  const remove = async () => {
    if (state.isDeleting || !window.confirm(t.confirmDelete)) return;
    if (!(await deleteRecommendation(application.id))) onDeleted();
  };

  return (
    <>
      <div className="request-preview">
        {onOpen && (
          <LookAgain
            items={checkRequest(own, application.university_name, others).map((finding) => ({ text: textOf(finding), onOpen: () => onOpen(finding.part) }))}
            nothing={t.nothing}
          />
        )}
        <div className={`request-result${!isDraft && has('request') && has('facts') ? ' both' : ''}`}>
          <p className="letter-rules">{isDraft ? t.draftRule : t.rule}</p>
          {isDraft && (!has('draft') ? <p className="applications-box">{t.draftEmpty}</p> : (
            <>
              <PdfButton
                missing={missingInDraft(draft)}
                name={copy.training.recommendation.draftFileName}
                make={async () => (await import('@/lib/recommendationPdf')).createDraftPdf(draft, language, copy)}
              />
              <CopyButton text={draftText(draft)}>{t.copyDraft}</CopyButton>
              <Letter view={draft} lang={lang} />
            </>
          ))}
          {!isDraft && !has('request') && !has('facts') && <p className="applications-box">{t.empty}</p>}
          {!isDraft && has('request') && (
            <section aria-labelledby="request-message">
              <h3 id="request-message">{t.steps.request}</h3>
              <p className="request-message" lang={lang}>{own.request.text.trim()}</p>
              <CopyButton text={own.request.text.trim()}>{t.copyMessage}</CopyButton>
            </section>
          )}
          {!isDraft && has('facts') && (
            <section aria-labelledby="request-sheet">
              <h3 id="request-sheet">{t.steps.facts}</h3>
              <PdfButton
                missing={missingInSheet(sheet)}
                name={copy.training.recommendation.fileName}
                make={async () => (await import('@/lib/recommendationPdf')).createSheetPdf(sheet, language)}
              />
              <Sheet view={sheet} lang={lang} />
            </section>
          )}
        </div>
      </div>
      {hasSaved(state, application.id, RECOMMENDATION_PARTS) && (
        <button type="button" className="applications-quiet" aria-disabled={state.isDeleting} onClick={() => void remove()}>{t.delete}</button>
      )}
    </>
  );
}
