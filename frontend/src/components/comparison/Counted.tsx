/** The free comparisons of a student without a package. Contract: "How many times" in docs/decisions/0040-two-packages.md */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy } from '@/i18n';
import { countPair, countedNow, isCounted, loadCounted, useCounted } from '@/lib/comparison/counted';
import { COMPARISON_LIMITS, programSelection, type Choice } from '@/lib/comparison/selection';
import { setSignInReason } from '@/lib/keptResults';
import { PACKAGE_DETAILS, PackageTier } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';
import type { CountedPairs } from '@/services/comparisons';

const pairsIn = (counted: CountedPairs, choices: Choice[]) =>
  counted.pairs
    .map((pair) => pair.map((id) => choices.find((choice) => choice.id === id)))
    .filter((pair) => pair.every(Boolean));

/** None of the free comparisons is left. `choices`: where the list of earlier ones is below. */
function NoneLeft({ counted, choices = [] }: { counted: CountedPairs; choices?: Choice[] }) {
  const c = useCopy().comparison.counted;
  return (
    <p aria-live="polite">
      {c.noneLeft(counted.limit)}{pairsIn(counted, choices).length > 0 && ` ${c.openAgain}`}{' '}
      <Link to={ROUTES.packages} className="underline">{c.unlimited(PACKAGE_DETAILS[PackageTier.APPLICATION_PREP].name)}</Link>
    </p>
  );
}

const isSame = (one: number[], other: number[]) => one.length === other.length && one.every((id) => other.includes(id));

/** In the place of two programs that were not compared yet. `onOpen`: they are now, after something the student did here. */
export function UncountedPair({ pair, choices, onOpen }: { pair: number[]; choices: Choice[]; onOpen: () => void }) {
  const copy = useCopy();
  const c = copy.comparison.counted;
  const { user } = useAuth();
  const { counted, busy, failed } = useCounted();
  const boxRef = useRef<HTMLDivElement>(null);
  /** Requests that ended without opening the pair. */
  const [ended, setEnded] = useState(0);
  useEffect(() => {
    // The button that was pressed can be gone.
    if (ended && document.activeElement === document.body) boxRef.current?.focus();
  }, [ended]);

  if (!user) {
    return (
      <p className="comparison-empty">
        {c.signIn(COMPARISON_LIMITS[PackageTier.FREE].in_total)}{' '}
        <Link to={ROUTES.login} onClick={() => setSignInReason('downloads')}>{copy.comparison.exports.signIn}</Link>
      </p>
    );
  }

  const act = async (request: () => Promise<boolean>) => {
    if (busy) return;
    await request();
    const now = countedNow();
    // The student can have chosen something else meanwhile.
    if (!isSame(programSelection.store.get().selected.map(({ id }) => id), pair)) return;
    if (now && isCounted(now, pair)) onOpen();
    else setEnded((times) => times + 1);
  };
  const left = counted ? Math.max(0, counted.limit - counted.pairs.length) : 0;
  const hasFailed = failed === 'load' || (failed !== null && isSame(failed, pair));
  return (
    <div ref={boxRef} tabIndex={-1} className="comparison-empty">
      {hasFailed ? (
        <div role="alert" className="comparison-limit">
          <p>{c.failed}</p>
          <button type="button" className="compare-button" onClick={() => void act(failed === 'load' ? loadCounted : () => countPair(pair))}>
            {copy.common.tryAgain}
          </button>
        </div>
      ) : counted && (left === 0 ? <NoneLeft counted={counted} choices={choices} /> : (
        <>
          <p>{c.uses(counted.limit, left)}</p>
          <button type="button" className="action-button primary" aria-disabled={busy} onClick={() => void act(() => countPair(pair))}>{c.compare}</button>
        </>
      ))}
      <p role="status">{busy || (!counted && !hasFailed) ? copy.comparison.kept.loading : ''}</p>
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
export function PdfCount({ counted }: { counted: CountedPairs }) {
  const c = useCopy().comparison.counted;
  const left = Math.max(0, counted.limit - counted.pairs.length);
  return left === 0 ? <NoneLeft counted={counted} /> : <p>{c.pdfUses(counted.limit, left)}</p>;
}
