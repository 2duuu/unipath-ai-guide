/** PDF and Excel downloads. They need a signed-in account. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PdfCount } from '@/components/comparison/Counted';
import { MoreAtOnceLink } from '@/components/comparison/MoreAtOnceLink';
import { useCopy } from '@/i18n';
import { useAuth } from '@/contexts/AuthContext';
import { isCounted, loadCounted, useCounted } from '@/lib/comparison/counted';
import { programChoice } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import { ApiError } from '@/services/api';
import { requestComparisonExport } from '@/services/exports';
import { today } from '@/lib/deadlines';
import type { ComparisonData } from '@/types/quiz';

type Failure = 'signIn' | 'expired' | 'generic';
const FAILURES: Record<number, Failure> = { 400: 'expired', 401: 'signIn' };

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

export function ComparisonExports({ data, excelHint, selected, limit, snapshot, onSignIn }: {
  data: ComparisonData;
  excelHint: string;
  selected: number[];
  /** The most programs in the PDF. null: no limit. */
  limit: number | null;
  snapshot: string;
  onSignIn: () => void;
}) {
  const c = useCopy().comparison;
  const e = c.exports;
  /** Boxes the student changed; the others follow the comparison. */
  const [changed, setChanged] = useState<Record<number, boolean>>({});
  const [progress, setProgress] = useState<'idle' | 'busy' | 'done'>('idle');
  const [failure, setFailure] = useState<Failure | null>(null);

  const wanted = data.programs.map((program) => program.program_id).filter((id) => changed[id] ?? selected.includes(id));
  // With a limit, what is compared comes before what was only ticked here.
  const fits = [...wanted].sort((a, b) => Number(selected.includes(b)) - Number(selected.includes(a))).slice(0, limit ?? undefined);
  const chosen = wanted.filter((id) => fits.includes(id));
  const isChecked = (id: number) => chosen.includes(id);
  const isFull = limit !== null && chosen.length >= limit;
  const { user } = useAuth();
  const { counted } = useCounted();
  /** What the PDF would count, if anything. */
  const counting = user && limit !== null && chosen.length > 1 && counted && !isCounted(counted, chosen) ? counted : null;
  const isNoneLeft = counting !== null && counting.pairs.length >= counting.limit;
  const busy = progress === 'busy';

  const exportFile = async (format: 'pdf' | 'xlsx') => {
    setFailure(null);
    setProgress('busy');
    try {
      const date = today();
      if (format === 'pdf') {
        const result = await requestComparisonExport({ format, snapshot, program_ids: chosen });
        if (counting) void loadCounted();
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
      if (error instanceof ApiError && error.status === 409 && await loadCounted()) return; // another tab used the last one
      setFailure((error instanceof ApiError && FAILURES[error.status]) || 'generic');
    }
  };

  return (
    <div className="comparison-exports">
      <h3>{e.title}</h3>
      <div className="comparison-files">
      <div>
      <fieldset>
        <legend>{e.pdfPrograms}</legend>
        {data.programs.map(({ program_id: id, program_name: name, university_name: university }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={isChecked(id)}
              disabled={isFull && !isChecked(id)}
              onChange={(event) => setChanged({ ...changed, [id]: event.target.checked })}
            />
            <span>{c.program(name, university)}</span>
          </label>
        ))}
      </fieldset>
        {isFull && <p>{e.pdfLimit(limit)} <MoreAtOnceLink className="underline" /></p>}
        {counting && <PdfCount counted={counting} choices={data.programs.map(programChoice)} />}
        <button type="button" className="action-button primary" disabled={busy || !chosen.length || isNoneLeft} onClick={() => exportFile('pdf')}>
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
        </div>
      )}
    </div>
  );
}
