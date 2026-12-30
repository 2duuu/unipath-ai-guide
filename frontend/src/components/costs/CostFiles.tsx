/** The PDF and the Excel file of an estimate. Each file is one export of the package. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { SignInLink } from '@/components/applications/Account';
import { useCopy } from '@/i18n';
import { ownDay } from '@/components/costs/numbers';
import { costReport } from '@/lib/costReport';
import { download } from '@/lib/download';
import type { Content } from '@/lib/estimate';
import { exportCounter, type CostFailure, type CostsState } from '@/lib/estimates';
import { ROUTES } from '@/lib/routes';
import type { FileFormat } from '@/services/costs';

/** `randomUUID` is only there on a secure address. */
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function makeFile(format: FileFormat, content: Content, position: number, costs: CostsState): Promise<Blob> {
  const report = costReport(content, position, costs.testData, costs.rates);
  const blob = format === 'pdf' ? (await import('@/lib/costPdf')).createCostPdf(report) : await (await import('@/lib/costExcel')).createCostExcel(report);
  if (!blob?.size) throw new Error('No file was made'); // jsPDF only logs its errors
  return blob;
}

export function CostFiles({ content, position, costs }: { content: Content; position: number; costs: CostsState }) {
  const copy = useCopy();
  const { files: t } = copy.costs;
  const isBusy = useRef(false);
  const isHere = useRef(true);
  const [progress, setProgress] = useState<'busy' | 'ready' | null>(null);
  const [failed, setFailed] = useState<{ format: FileFormat; key: string; failure: CostFailure } | null>(null);
  const limit = costs.limits.exports;
  const left = limit === null ? null : Math.max(0, limit - costs.exportsUsed);

  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);

  const save = async (format: FileFormat, key: string) => {
    if (isBusy.current) return;
    isBusy.current = true;
    const countExport = exportCounter();
    setFailed(null);
    setProgress('busy');
    let failure: CostFailure | null;
    try {
      // The file first: one that cannot be made costs no export.
      const file = await makeFile(format, content, position, costs);
      failure = await countExport(format, key);
      if (!failure) download(file, `${t.name(ownDay())}.${format}`);
    } catch {
      failure = 'generic';
    }
    isBusy.current = false;
    if (!isHere.current) return;
    setProgress(failure ? null : 'ready');
    if (failure && failure !== 'full') setFailed({ format, key, failure });
  };
  const button = (format: FileFormat, Icon: typeof FileText) => (
    <button type="button" className="applications-button primary" disabled={left === 0} aria-disabled={progress === 'busy'} onClick={() => void save(format, newKey())}>
      <Icon aria-hidden="true" />{t[format]}
    </button>
  );

  return (
    <section className="applications-box cost-files" aria-labelledby="cost-files">
      <h2 id="cost-files">{t.title}</h2>
      <p className="cost-files-hint">{t.hint}</p>
      <div className="cost-buttons cost-downloads">
        {button('pdf', FileText)}
        {button('xlsx', FileSpreadsheet)}
      </div>
      {left === 0
        ? <p>{t.usedAll} <Link to={ROUTES.packages}>{copy.applications.seePackages}</Link></p>
        : <p className="applications-small">{left === null ? t.unlimited : t.left(left, limit)}</p>}
      <p role="status">{progress && t[progress === 'busy' ? 'preparing' : 'ready']}</p>
      {failed && (
        <div role="alert" className="applications-alert">
          <p>{t.failures[failed.failure === 'signIn' || failed.failure === 'notIncluded' ? failed.failure : 'generic']}</p>
          {failed.failure === 'signIn'
            ? <p><SignInLink from="costs">{copy.nav.logIn}</SignInLink></p>
            : <button type="button" className="applications-button" onClick={() => void save(failed.format, failed.key)}>{copy.common.tryAgain}</button>}
        </div>
      )}
    </section>
  );
}
