/** The free comparisons of a student without a package. Contract: "How many times" in docs/decisions/0040-two-packages.md */
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy } from '@/i18n';
import { countPair, loadCounted, useCounted } from '@/lib/comparison/counted';
import { COMPARISON_LIMITS, type Choice } from '@/lib/comparison/selection';
import { setSignInReason } from '@/lib/keptResults';
import { PACKAGE_DETAILS, PackageTier } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';
import type { CountedPairs } from '@/services/comparisons';

const pairsIn = (counted: CountedPairs, choices: Choice[]) =>
  counted.pairs
    .map((pair) => pair.map((id) => choices.find((choice) => choice.id === id)))
    .filter((pair) => pair.every(Boolean));

/** None of the free comparisons is left. */
export function NoneLeft({ counted, choices }: { counted: CountedPairs; choices: Choice[] }) {
  const c = useCopy().comparison.counted;
  return (
    <p aria-live="polite">
      {c.noneLeft(counted.limit)}{pairsIn(counted, choices).length > 0 && ` ${c.openAgain}`}{' '}
      <Link to={ROUTES.packages} className="underline">{c.unlimited(PACKAGE_DETAILS[PackageTier.APPLICATION_PREP].name)}</Link>
    </p>
  );
}

/** In the place of two programs that were not compared yet. */
export function UncountedPair({ pair, choices, onCounted }: { pair: number[]; choices: Choice[]; onCounted: () => void }) {
  const copy = useCopy();
  const c = copy.comparison.counted;
  const { user } = useAuth();
  const { counted, busy, failed } = useCounted();
  if (!user) {
    return (
      <p className="comparison-empty">
        {c.signIn(COMPARISON_LIMITS[PackageTier.FREE].in_total)}{' '}
        <Link to={ROUTES.login} onClick={() => setSignInReason('downloads')}>{copy.comparison.exports.signIn}</Link>
      </p>
    );
  }
  const count = async () => {
    if (!busy && await countPair(pair)) onCounted();
  };
  if (failed) {
    return (
      <div role="alert" className="comparison-limit">
        <p>{c.failed}</p>
        <button type="button" className="compare-button" onClick={() => void (counted ? count() : loadCounted())}>{copy.common.tryAgain}</button>
      </div>
    );
  }
  if (!counted) return <p role="status" className="comparison-empty">{copy.comparison.kept.loading}</p>;
  const left = Math.max(0, counted.limit - counted.pairs.length);
  return (
    <div className="comparison-empty">
      {left === 0 ? <NoneLeft counted={counted} choices={choices} /> : (
        <>
          <p>{c.uses(counted.limit, left)}</p>
          <button type="button" className="action-button primary" aria-disabled={busy} onClick={() => void count()}>{c.compare}</button>
        </>
      )}
    </div>
  );
}

/** Opens an earlier pair again, without counting. */
export function CountedList({ choices, onOpen }: { choices: Choice[]; onOpen: (pair: Choice[]) => void }) {
  const c = useCopy().comparison.counted;
  const { counted } = useCounted();
  if (!counted || counted.limit === null || counted.pairs.length === 0) return null;
  return (
    <section className="comparison-counted" aria-labelledby="comparison-counted-title">
      <h3 id="comparison-counted-title">{c.title(counted.pairs.length, counted.limit)}</h3>
      <ul>
        {pairsIn(counted, choices).map((pair) => (
          <li key={pair.map(({ id }) => id).join('-')}>
            <button type="button" className="compare-button" onClick={() => onOpen(pair)}>
              {pair.map(({ label }) => label).join(' + ')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Below the programs in the PDF: whether their pair still has to be counted. */
export function PdfCount({ counted, choices }: { counted: CountedPairs; choices: Choice[] }) {
  const c = useCopy().comparison.counted;
  const left = Math.max(0, counted.limit - counted.pairs.length);
  return left === 0 ? <NoneLeft counted={counted} choices={choices} /> : <p>{c.pdfUses(counted.limit, left)}</p>;
}
