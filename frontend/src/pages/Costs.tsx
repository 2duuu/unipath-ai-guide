/** "Cost calculator": the student's estimates, and one that is open. Contract: docs/decisions/0036-cost-calculator.md */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Check, LoaderCircle } from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { SignInLink } from '@/components/applications/Account';
import { NAME_LENGTH } from '@/components/applications/Forms';
import { CostFiles } from '@/components/costs/CostFiles';
import { CostSplit } from '@/components/costs/CostSplit';
import { EstimateForm } from '@/components/costs/EstimateForm';
import { Ring } from '@/components/costs/Ring';
import { CompareHomes, Totals } from '@/components/costs/Totals';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy, useLanguage } from '@/i18n';
import { costFor, type Period } from '@/lib/costPeriod';
import { splitOf } from '@/lib/costSplit';
import { estimateName, periodName, toPayText } from '@/lib/costText';
import { emptyContent, inputOf, type Content } from '@/lib/estimate';
import {
  chooseEstimate, createEstimate, deleteEstimates, isUnsaved, loadCosts, loadRates, retryCosts, saveCostsNow, useCosts, type CostFailure, type EstimateState,
} from '@/lib/estimates';
import { setSignInReason } from '@/lib/keptResults';
import { PackageTier } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';
import { COST_LIMITS } from '@/lib/services';
import '@/components/applications/applications.css';
import '@/components/costs/costs.css';

/** Loads the estimates, again when the student comes back to the tab. What waits is saved when they leave the estimate. */
function useOwnCosts(open: number | null) {
  const account = useAuth().user?.id;
  useEffect(() => {
    if (account === undefined) return;
    const load = () => {
      if (document.visibilityState !== 'hidden') void loadCosts();
    };
    load();
    document.addEventListener('visibilitychange', load);
    window.addEventListener('packageUpdated', load);
    return () => {
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('packageUpdated', load);
    };
  }, [account]);
  useEffect(() => {
    if (account !== undefined) void loadRates();
  }, [account]);
  useEffect(() => saveCostsNow, [open]);
  return useCosts();
}

/** Not announced: it changes all the time. A failure is. */
function SaveState({ estimate }: { estimate: EstimateState }) {
  const { costs: t } = useCopy();
  if (!estimate.isTouched || estimate.failure || estimate.conflict) return null;
  const isSaving = isUnsaved(estimate);
  const Icon = isSaving ? LoaderCircle : Check;
  return <p className="cost-saving"><Icon aria-hidden="true" />{isSaving ? t.saving : t.saved}</p>;
}

function SavingProblems({ estimate, position, testData, rates }: Pick<ReturnType<typeof useCosts>, 'testData' | 'rates'> & { estimate: EstimateState; position: number }) {
  const copy = useCopy();
  const language = useLanguage();
  const { costs: t } = copy;
  const { id, failure, conflict } = estimate;
  if (conflict) {
    return (
      <div role="alert" className="applications-alert">
        <p>{t.conflict}</p>
        <p>{t.other(estimateName(conflict.content, position, testData, copy, language), toPayText(costFor('month', inputOf(conflict.content, testData, rates)), copy, conflict.content.currency))}</p>
        <div className="cost-buttons">
          <button type="button" className="applications-button" onClick={() => chooseEstimate(id, 'own')}>{t.keepOwn}</button>
          <button type="button" className="applications-button" onClick={() => chooseEstimate(id, 'other')}>{t.useOther}</button>
        </div>
      </div>
    );
  }
  if (!failure || failure === 'full') return null;
  return (
    <div role="alert" className="applications-alert">
      <p>{t.failures[failure]}</p>
      {failure === 'signIn' && <p><SignInLink from="costs">{copy.nav.logIn}</SignInLink></p>}
      {failure === 'generic' && <button type="button" className="applications-button" onClick={retryCosts}>{copy.common.tryAgain}</button>}
    </div>
  );
}

export default function Costs() {
  const copy = useCopy();
  const language = useLanguage();
  const { costs: t, services } = copy;
  const { user, loading } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const openId: number | null = typeof state?.estimate === 'number' ? state.estimate : null;
  const costs = useOwnCosts(openId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isBusy = useRef(false);
  const isHere = useRef(true);
  const [isDeleted, setIsDeleted] = useState(false);
  /** What could not be started. */
  const [refused, setRefused] = useState<{ content: Content; failure: CostFailure } | null>(null);

  const { isLoaded, estimates, testData, rates, period } = costs;
  /** What the student pays in a month, everywhere but in the open estimate, or in another period. */
  const toPay = (content: Content, each: Period = 'month') => toPayText(costFor(each, inputOf(content, testData, rates)), copy, content.currency);
  const isKnown = Boolean(user) && isLoaded;
  const position = estimates.findIndex(({ id }) => id === openId);
  const estimate = isKnown && position >= 0 ? estimates[position] : null;
  const limit = costs.limits.estimates;
  const isFull = limit !== null && estimates.length >= limit;
  const isFree = limit === COST_LIMITS[PackageTier.FREE].estimates;
  const limitText = isFree ? t.freeLimit(limit, COST_LIMITS[PackageTier.APPLICATION_PREP].estimates) : t.limit(limit ?? estimates.length);

  // The page says it in place of "New estimate" once it knows, and not after there is room again.
  useEffect(() => {
    if (isFull) setRefused((before) => (before?.failure === 'full' ? null : before));
  }, [isFull]);
  useEffect(() => setSignInReason(null), []); // an earlier sign-in was not completed
  const shownBefore = useRef(openId);
  useEffect(() => {
    if (state?.focusHeading || shownBefore.current !== openId) headingRef.current?.focus();
    shownBefore.current = openId;
    if (openId !== null) setIsDeleted(false);
  }, [state, openId]);

  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);

  const start = useCallback(async (content: Content) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setRefused(null);
    setIsDeleted(false);
    const made = await createEstimate(content);
    isBusy.current = false;
    if (!isHere.current) return; // the student went on to another page
    if ('id' in made) navigate(ROUTES.costs, { replace: content.program !== '' || content.university !== '', state: { estimate: made.id } });
    else if (made.failure) setRefused({ content, failure: made.failure });
  }, [navigate]);

  /** The names that another page sent. They are taken once, so that a reload or Back makes no second estimate. */
  const names = state?.newEstimate as { program: string; university: string } | undefined;
  useEffect(() => {
    if (!names || !isKnown) return;
    navigate(ROUTES.costs, { replace: true, state: null });
    if (!isFull) void start({ ...emptyContent(), program: names.program.slice(0, NAME_LENGTH), university: names.university.slice(0, NAME_LENGTH) });
  }, [names, isKnown, isFull, navigate, start]);

  const nameOf = (content: Content, place: number) => estimateName(content, place, testData, copy, language);
  const remove = async () => {
    if (isBusy.current || !window.confirm(estimate ? t.confirmOne(nameOf(estimate.content, position)) : t.confirmAll)) return;
    isBusy.current = true;
    const isDone = await deleteEstimates(estimate?.id);
    isBusy.current = false;
    if (!isDone || !isHere.current) return;
    if (estimate) navigate(ROUTES.costs, { replace: true, state: { focusHeading: true } });
    else headingRef.current?.focus();
    setIsDeleted(true);
  };
  const deletionFailure = costs.deletionFailure && (
    <p role="alert" className="applications-alert">
      {t.failures.delete} {costs.deletionFailure === 'signIn' && <SignInLink from="costs">{copy.nav.logIn}</SignInLink>}
    </p>
  );
  /** A real link would put a # into the address. */
  const showTotals = () => {
    document.getElementById('cost-totals')?.scrollIntoView();
    document.getElementById('cost-totals-title')?.focus({ preventScroll: true });
  };

  return (
    <div className="costs-page min-h-screen flex flex-col">
      <Navbar />
      <main className="applications costs flex-1 w-full">
        <header className={estimate ? 'cost-header open' : 'cost-header'}>
          {estimate && <p><Link to={ROUTES.costs} state={{ focusHeading: true }}><span aria-hidden="true">← </span>{t.all}</Link></p>}
          <h1 ref={headingRef} tabIndex={-1}>{services.names.cost_calculator}</h1>
          {estimate ? <p className="cost-title">{nameOf(estimate.content, position)}</p> : <p className="cost-intro">{t.intro}</p>}
        </header>
        {!loading && !user && (
          <div className="applications-box">
            <p>{t.signInHint}</p>
            <p><SignInLink from="costs">{t.signIn}</SignInLink></p>
          </div>
        )}
        {user && !isKnown && !costs.failure && <p role="status">{t.loading}</p>}
        {user && costs.failure && (
          <div role="alert" className="applications-alert">
            <p>{t.loadFailed} {costs.failure === 'signIn' && copy.applications.failures.signIn}</p>
            {costs.failure === 'signIn'
              ? <p><SignInLink from="costs">{copy.nav.logIn}</SignInLink></p>
              : <button type="button" className="applications-button" onClick={() => void loadCosts()}>{copy.common.tryAgain}</button>}
          </div>
        )}

        {estimate && (
          <>
            <SavingProblems estimate={estimate} position={position} testData={testData} rates={rates} />
            <div className="cost-columns">
              <div>
                <EstimateForm key={estimate.id} estimate={estimate} testData={testData} rates={rates} />
              </div>
              <div className="cost-side">
                <Totals content={estimate.content} testData={testData} rates={rates} areRatesKnown={costs.areRatesKnown} period={period} />
                <SaveState estimate={estimate} />
              </div>
            </div>
            <CostSplit content={estimate.content} testData={testData} rates={rates} period={period} />
            <CompareHomes content={estimate.content} testData={testData} rates={rates} period={period} />
            <CostFiles key={estimate.id} content={estimate.content} position={position} costs={costs} />
            {deletionFailure}
            <button type="button" className="applications-button" onClick={() => void remove()}>{t.deleteOne}</button>
            <a
              className="cost-bar" href={ROUTES.costs}
              onClick={(event) => {
                event.preventDefault();
                showTotals();
              }}
            >
              <span>{periodName(period, estimate.content.years, copy)}</span> <strong>{toPay(estimate.content, period)}</strong> <span className="cost-bar-more">{t.totals.seeAll}</span>
            </a>
          </>
        )}

        {isKnown && !estimate && (
          <>
            <p role="status" className="applications-status">{isDeleted && t.deleted}</p>
            {refused && (
              <div role="alert" className="applications-alert">
                <p>{refused.failure === 'full' ? limitText : t.failures.create}</p>
                {refused.failure !== 'full' && (
                  <button type="button" className="applications-button" onClick={() => void start(refused.content)}>{copy.common.tryAgain}</button>
                )}
              </div>
            )}
            {isFull ? (
              <>
                <p>{limitText} <Link to={ROUTES.packages}>{copy.applications.seePackages}</Link></p>
                {isFree && <p className="applications-small">{t.payForOne}</p>}
              </>
            ) : (
              <button type="button" className="applications-button primary" onClick={() => void start(emptyContent())}>{t.new}</button>
            )}
            {limit !== null && estimates.length <= limit && <p className="applications-small cost-used">{t.savedOf(estimates.length, limit)}</p>}
            {estimates.length > 0 ? (
              <section aria-labelledby="cost-list">
                <h2 id="cost-list" className="cost-list-title">{t.list}</h2>
                <ul className="cost-list">
                  {estimates.map(({ id, content }, place) => {
                    const { stay, costs: paid, extras, currency } = inputOf(content, testData, rates);
                    return (
                      <li key={id}>
                        <div>
                          <Link to={ROUTES.costs} state={{ estimate: id }}>{nameOf(content, place)}</Link>
                          <p><span>{t.period.names.month}</span> <strong>{toPay(content)}</strong></p>
                        </div>
                        <Ring groups={splitOf(stay, paid, rates, extras, currency)} isSmall />
                      </li>
                    );
                  })}
                </ul>
                {deletionFailure}
                <button type="button" className="applications-button" onClick={() => void remove()}>{t.deleteAll}</button>
              </section>
            ) : <p>{t.empty}</p>}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
