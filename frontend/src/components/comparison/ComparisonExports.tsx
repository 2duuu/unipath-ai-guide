/** PDF and Excel downloads. The server decides whether the student's package includes them. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCopy } from '@/i18n';
import { ROUTES } from '@/lib/routes';
import { ApiError } from '@/services/api';
import { requestComparisonExport } from '@/services/exports';
import type { ComparisonData } from '@/types/quiz';

type Failure = 'signIn' | 'notIncluded' | 'expired' | 'generic';
const FAILURES: Record<number, Failure> = { 400: 'expired', 401: 'signIn', 403: 'notIncluded' };

/** The student's own date as YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers start the download only after this task.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ComparisonExports({ data, excelHint, selected, snapshot, onSignIn }: {
  data: ComparisonData;
  excelHint: string;
  selected: number[];
  snapshot: string;
  onSignIn: () => void;
}) {
  const c = useCopy().comparison;
  const e = c.exports;
  /** Boxes the student changed; the others follow the comparison. */
  const [changed, setChanged] = useState<Record<number, boolean>>({});
  const [progress, setProgress] = useState<'idle' | 'busy' | 'done'>('idle');
  const [failure, setFailure] = useState<Failure | null>(null);

  const isChecked = (id: number) => changed[id] ?? selected.includes(id);
  const chosen = data.programs.map((program) => program.program_id).filter(isChecked);
  const busy = progress === 'busy';

  const exportFile = async (format: 'pdf' | 'xlsx') => {
    setFailure(null);
    setProgress('busy');
    try {
      const date = today();
      if (format === 'pdf') {
        const result = await requestComparisonExport({ format, snapshot, program_ids: chosen });
        const { createPdfBlob } = await import('@/lib/comparison/pdf');
        download(await createPdfBlob(result), e.pdfFile(date));
      } else {
        const result = await requestComparisonExport({ format, snapshot });
        const { createExcelBlob } = await import('@/lib/comparison/excel');
        download(await createExcelBlob(result, selected), e.excelFile(date));
      }
      setProgress('done');
    } catch (error) {
      setProgress('idle');
      setFailure((error instanceof ApiError && FAILURES[error.status]) || 'generic');
    }
  };

  return (
    <div className="comparison-exports">
      <h3>{e.title}</h3>
      <p>{e.included}</p>
      <div className="comparison-files">
      <div>
      <fieldset>
        <legend>{e.pdfPrograms}</legend>
        {data.programs.map(({ program_id: id, program_name: name, university_name: university }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={isChecked(id)}
              onChange={(event) => setChanged({ ...changed, [id]: event.target.checked })}
            />
            <span>{c.program(name, university)}</span>
          </label>
        ))}
      </fieldset>
        <button type="button" className="action-button primary" disabled={busy || !chosen.length} onClick={() => exportFile('pdf')}>
          {e.pdf}
        </button>
      </div>
      <div>
        <p>{excelHint}</p>
        <button type="button" className="action-button primary" disabled={busy} onClick={() => exportFile('xlsx')}>
          {e.excel}
        </button>
      </div>
      </div>
      <p role="status">{busy ? e.preparing : progress === 'done' ? e.ready : ''}</p>
      {failure && (
        <div role="alert" className="comparison-limit">
          <p>{e.errors[failure]}</p>
          {failure === 'signIn' && (
            <p>
              <Link to={ROUTES.login} onClick={onSignIn}>{e.signIn}</Link>{' '}
              <span>{e.signInHint}</span>
            </p>
          )}
          {failure === 'notIncluded' && (
            <p>
              <a href={ROUTES.packages} target="_blank" rel="noopener noreferrer">{e.seePackages}</a>{' '}
              <span>{e.newTab}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
