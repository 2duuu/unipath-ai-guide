/** How the letter was written. Contract: "Writing history" in docs/decisions/0033-motivation-letter.md */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useCopy } from '@/i18n';
import { download } from '@/lib/download';
import { segmentsOf } from '@/lib/letterHistory';
import { authHeaders } from '@/services/api';
import { getLetterHistory, removeLetterHistory, type HistoryRow } from '@/services/training';

function Step({ row, rows }: { row: HistoryRow; rows: HistoryRow[] }) {
  const copy = useCopy();
  const { history: t, steps } = copy.training.letter;
  return (
    <li className={row.kind === 'ai_draft' ? 'letter-step ai' : 'letter-step'}>
      <h4>{steps[row.section]}</h4>
      <p className="applications-small">
        <strong>{row.kind === 'copied' ? t.kinds.copied(row.copied_from ?? '') : t.kinds[row.kind]}</strong>{' '}
        <time dateTime={row.updated_at}>{copy.format.dateTime(row.updated_at)}</time>
      </p>
      {row.answers.some(({ answer }) => answer.trim()) && (
        <dl>
          {row.answers.filter(({ answer }) => answer.trim()).map(({ about, question, answer }) => (
            <div key={about}><dt>{question}</dt><dd>{answer}</dd></div>
          ))}
        </dl>
      )}
      {!row.text.trim() ? <p className="applications-small">{t.blank}</p> : (
        <p className="letter-paragraph">
          {segmentsOf(row, rows).map(({ text, isFromAi }, index) => (isFromAi
            ? <mark key={index}><span className="letter-from-ai">{t.fromAi}</span> <span>{text}</span></mark>
            : <span key={index}>{text}</span>))}
        </p>
      )}
    </li>
  );
}

/** `version` changes with each save, so that an open history is never old. */
export function LetterHistory({ application, letter, version }: { application: number; letter: string; version: string }) {
  const copy = useCopy();
  const { training: { letter: { history: t }, cv }, common, applications: a } = copy;
  const [isOpen, setIsOpen] = useState(false);
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [message, setMessage] = useState<{ text: string; isFailure: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    getLetterHistory(application, authHeaders()).then(
      (history) => {
        if (!isCurrent) return;
        setRows(history);
        setHasFailed(false);
      },
      () => isCurrent && setHasFailed(true),
    );
    return () => {
      isCurrent = false;
    };
  }, [application, isOpen, version, tries]);

  const save = async () => {
    if (!rows) return;
    setMessage(null);
    try {
      const { createHistoryPdf } = await import('@/lib/letterPdf');
      download(createHistoryPdf(rows, letter, copy), t.fileName);
    } catch {
      setMessage({ text: cv.downloadFailed, isFailure: true });
    }
  };
  const remove = async () => {
    if (!window.confirm(t.confirmDelete)) return;
    setMessage(null);
    try {
      await removeLetterHistory(application, authHeaders());
      setRows([]);
      setMessage({ text: a.deleted, isFailure: false });
      buttonRef.current?.focus();
    } catch {
      setMessage({ text: a.failures.generic, isFailure: true });
    }
  };

  return (
    <section className="letter-history">
      <h3>
        <button type="button" ref={buttonRef} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {t.title}<ChevronDown aria-hidden="true" className="training-tips-arrow" />
        </button>
      </h3>
      {isOpen && (
        <div>
          <p>{t.about}</p>
          {hasFailed && (
            <div role="alert" className="applications-alert">
              <p>{t.failed}</p>
              <button type="button" className="applications-button" onClick={() => setTries(tries + 1)}>{common.tryAgain}</button>
            </div>
          )}
          {!rows && !hasFailed && <p role="status">{t.loading}</p>}
          <p role="status" className="applications-status">{message && !message.isFailure && message.text}</p>
          {message?.isFailure && <p role="alert" className="applications-alert">{message.text}</p>}
          {rows && !rows.length && <p>{t.none}</p>}
          {rows && rows.length > 0 && (
            <>
              <div className="training-buttons">
                <button type="button" className="applications-button" onClick={() => void save()}>{t.download}</button>
                <button type="button" className="applications-quiet" onClick={() => void remove()}>{t.delete}</button>
              </div>
              <ol>{[...rows].reverse().map((row) => <Step key={row.id} row={row} rows={rows} />)}</ol>
            </>
          )}
        </div>
      )}
    </section>
  );
}
