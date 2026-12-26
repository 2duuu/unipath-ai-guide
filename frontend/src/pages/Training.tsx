/** "CV and letter training": three cards, and the CV. Contract: docs/decisions/0028-cv-and-letter-training.md and 0029 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { LockedBox, SignInLink } from '@/components/applications/Account';
import { CvPreview } from '@/components/training/CvPreview';
import { CvSteps } from '@/components/training/CvSteps';
import { SavingProblems } from '@/components/training/Saving';
import { CvSheet, LetterSheet } from '@/components/training/Sheet';
import { ExampleCv, Facts } from '@/components/training/Welcome';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy, type Language } from '@/i18n';
import { COUNTED_SECTIONS, isWritten, writtenSections } from '@/lib/cv';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import { hasUnsaved, loadTraining, saveNow, textsOf, useTraining, type TrainingState } from '@/lib/training';
import { CV_TEXTS } from '@/services/training';
import '@/components/applications/applications.css';
import '@/components/training/training.css';

/** Loads what the student wrote, again when they come back to the tab. What waits is saved when they leave the page. */
function useOwnTraining(page: 'training' | 'cv') {
  const account = useAuth().user?.id;
  useEffect(() => {
    if (account === undefined) return;
    const load = () => {
      if (document.visibilityState !== 'hidden') void loadTraining();
    };
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      document.removeEventListener('visibilitychange', load);
    };
  }, [account]);
  useEffect(() => saveNow, [page]); // both pages are this component
  return useTraining();
}

function Cards({ state }: { state: TrainingState }) {
  const { training: t, services } = useCopy();
  const texts = textsOf(state);
  const written = COUNTED_SECTIONS.filter((section) => writtenSections(texts).includes(section));
  return (
    <>
      <ul className="training-cards">
        <li className="training-card">
          <CvSheet written={COUNTED_SECTIONS.map((section) => written.includes(section))} />
          <div>
            <h2><Link to={ROUTES.cv} state={{ focusHeading: true }}>{t.cards.cv.title}</Link></h2>
            <p>{t.cards.cv.about}</p>
            <p className="training-card-state">{t.progress(written.length, COUNTED_SECTIONS.length)}</p>
          </div>
        </li>
        {(['motivation_letter', 'recommendation_letter'] as const).map((kind) => (
          <li key={kind} className="training-card soon">
            <LetterSheet kind={kind} />
            <div>
              <h2>{t.cards[kind].title}</h2>
              <p>{t.cards[kind].about}</p>
              <p className="training-card-state">{services.soon}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="applications-small">{t.general} {t.signInHint}</p>
    </>
  );
}

/** When a button goes away with its message, someone who uses the keyboard goes on at the nearest heading. */
function useKeptFocus(headingRef: RefObject<HTMLElement>) {
  const focused = document.activeElement;
  useEffect(() => {
    if (!focused || focused.isConnected || document.activeElement !== document.body) return;
    (document.getElementById('cv-step') ?? headingRef.current)?.focus();
  });
}

export default function Training({ page = 'training' }: { page?: 'training' | 'cv' }) {
  const copy = useCopy();
  const { training: t, applications: a, services } = copy;
  const { user, loading } = useAuth();
  const location = useLocation();
  const state = useOwnTraining(page);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [titles, setTitles] = useState<Language>('en');
  const [isDeleted, setIsDeleted] = useState(false);
  const isCv = page === 'cv';
  useKeptFocus(headingRef);

  useEffect(() => setSignInReason(null), []); // an earlier sign-in was not completed
  useEffect(() => {
    if (location.state?.focusHeading) headingRef.current?.focus();
  }, [location.state]);
  useEffect(() => setIsDeleted(false), [page]);

  const texts = textsOf(state);
  const isEmpty = !CV_TEXTS.some((part) => isWritten(texts[part]));
  /** Unsaved text stays on the page to be copied when the package has ended. */
  const isWriting = state.canEdit || hasUnsaved(state);
  const isKnown = state.canEdit !== null;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main className={`applications training flex-1 w-full${isCv && user && isWriting ? ' wide' : ''}`}>
        {user && (
          <p>
            <Link to={isCv ? ROUTES.training : ROUTES.documents} state={{ focusHeading: true }}><span aria-hidden="true">← </span>{isCv ? services.names.cv_letters : copy.documents.title}</Link>
          </p>
        )}
        <h1 ref={headingRef} tabIndex={-1}>{isCv ? t.cards.cv.title : services.names.cv_letters}</h1>
        {!(isCv && isKnown && isWriting) && <p>{t.intro}</p>}
        {loading ? <p role="status">{t.loading}</p> : !user ? (
          <>
            <Facts />
            <div className="applications-box">
              <p>{t.signInHint}</p>
              <p><SignInLink from={page}>{a.signIn}</SignInLink></p>
            </div>
            <ExampleCv />
          </>
        ) : (
          <>
            {state.failure && (
              <div role="alert" className="applications-alert">
                <p>{t.loadFailed} {state.failure === 'signIn' && a.failures.signIn}</p>
                {state.failure === 'signIn'
                  ? <p><SignInLink from={page}>{copy.nav.logIn}</SignInLink></p>
                  : <button type="button" className="applications-button" onClick={() => void loadTraining()}>{copy.common.tryAgain}</button>}
              </div>
            )}
            {!isKnown && !state.failure && <p role="status">{t.loading}</p>}
            <SavingProblems state={state} from={page} />
            {isKnown && !isWriting && <LockedBox>{t.notIncluded}{!isEmpty && ` ${t.keepsTexts}`}</LockedBox>}
            {isKnown && <p role="status" className="applications-status">{isDeleted && isEmpty && a.deleted}</p>}
            {isKnown && (isWriting || !isEmpty) && (
              !isCv ? <>{isWriting && <Facts />}<Cards state={state} /></>
                : isWriting ? <CvSteps state={state} titles={titles} onTitles={setTitles} onDeleted={() => setIsDeleted(true)} />
                : (
                  <CvPreview
                    state={state}
                    titles={titles}
                    onTitles={setTitles}
                    onOpen={null}
                    onDeleted={() => setIsDeleted(true)}
                  />
                )
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
