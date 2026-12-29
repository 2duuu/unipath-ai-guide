/** "CV and letter training": three cards, the CV and the letters. Contracts: docs/decisions/0028-cv-and-letter-training.md, 0029 and 0033 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { LockedBox, SignInLink, WithEntries } from '@/components/applications/Account';
import { CvPreview } from '@/components/training/CvPreview';
import { CvSteps } from '@/components/training/CvSteps';
import { isLetterSaved, Letters } from '@/components/training/Letters';
import { SavingProblems } from '@/components/training/Saving';
import { CvSheet, LetterSheet } from '@/components/training/Sheet';
import { ExampleCv, Facts } from '@/components/training/Welcome';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy, type Language } from '@/i18n';
import { COUNTED_SECTIONS, isWritten, writtenSections } from '@/lib/cv';
import { writtenParts } from '@/lib/letter';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import { hasUnsaved, letterOf, loadTraining, saveNow, textsOf, useTraining, type TrainingState } from '@/lib/training';
import { CV_TEXTS } from '@/services/training';
import '@/components/applications/applications.css';
import '@/components/training/training.css';
import '@/components/training/letter.css';

type Page = 'training' | 'cv' | 'letter';
const lettersOf = (state: TrainingState) => Object.keys(state.letters).map(Number);

/** Loads what the student wrote, again when they come back to the tab. What waits is saved when they leave the page. */
function useOwnTraining(page: Page) {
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
  useEffect(() => saveNow, [page]); // all pages are this component
  return useTraining();
}

function Cards({ state }: { state: TrainingState }) {
  const { training: t, services } = useCopy();
  const texts = textsOf(state);
  const written = COUNTED_SECTIONS.filter((section) => writtenSections(texts).includes(section));
  const letters = lettersOf(state).filter((id) => writtenParts(letterOf(state, id)).length).length;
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
        <li className="training-card">
          <LetterSheet kind="motivation_letter" isSoon={false} />
          <div>
            <h2><Link to={ROUTES.letter} state={{ focusHeading: true }}>{t.cards.motivation_letter.title}</Link></h2>
            <p>{t.cards.motivation_letter.about}</p>
            <p className="training-card-state">{t.letter.started(letters)}</p>
          </div>
        </li>
        <li className="training-card soon">
          <LetterSheet kind="recommendation_letter" isSoon />
          <div>
            <h2>{t.cards.recommendation_letter.title}</h2>
            <p>{t.cards.recommendation_letter.about}</p>
            <p className="training-card-state">{services.soon}</p>
          </div>
        </li>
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
    (document.getElementById('cv-step') ?? document.getElementById('letter-step') ?? headingRef.current)?.focus();
  });
}

export default function Training({ page = 'training' }: { page?: Page }) {
  const copy = useCopy();
  const { training: t, applications: a, services } = copy;
  const { user, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const state = useOwnTraining(page);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [titles, setTitles] = useState<Language>('en');
  const [isDeleted, setIsDeleted] = useState(false);
  const isCv = page === 'cv';
  const isLetter = page === 'letter';
  /** The application whose letter is open. */
  const open: number | null = isLetter && typeof location.state?.application === 'number' ? location.state.application : null;
  useKeptFocus(headingRef);

  useEffect(() => setSignInReason(null), []); // an earlier sign-in was not completed
  useEffect(() => {
    if (location.state?.focusHeading) headingRef.current?.focus();
  }, [location.state]);
  useEffect(() => {
    if (!isLetter || open !== null) setIsDeleted(false);
  }, [isLetter, open]);

  const texts = textsOf(state);
  const hasCv = CV_TEXTS.some((part) => isWritten(texts[part]));
  const hasLetters = lettersOf(state).some((id) => isLetterSaved(state, id));
  const isEmpty = isCv ? !hasCv : isLetter ? !hasLetters : !hasCv && !hasLetters;
  /** Unsaved text stays on the page to be copied when the package has ended. */
  const isWriting = state.canEdit || (!isLetter && hasUnsaved(state)) || (!isCv && lettersOf(state).some((id) => hasUnsaved(state, id)));
  const isKnown = state.canEdit !== null;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main className={`applications training flex-1 w-full${(isCv || open !== null) && user && isWriting ? ' wide' : ''}`}>
        {user && (
          <p>
            <Link to={page === 'training' ? ROUTES.documents : ROUTES.training} state={{ focusHeading: true }}>
              <span aria-hidden="true">← </span>{page === 'training' ? copy.documents.title : services.names.cv_letters}
            </Link>
            {open !== null && <>{' '}<Link className="letter-all" to={ROUTES.letter} state={{ focusHeading: true }}>{t.letter.all}</Link></>}
          </p>
        )}
        <h1 ref={headingRef} tabIndex={-1}>{isCv ? t.cards.cv.title : isLetter ? t.cards.motivation_letter.title : services.names.cv_letters}</h1>
        {!((isCv || isLetter) && isKnown && isWriting) && <p>{t.intro}</p>}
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
            {isKnown && <p role="status" className="applications-status">{isDeleted && (isLetter || isEmpty) && a.deleted}</p>}
            {isKnown && isLetter && (isWriting || !isEmpty) && (
              <WithEntries key={user.id} from="letter">
                {({ applications }) => (
                  <Letters
                    state={state}
                    applications={applications}
                    open={open}
                    onDeleted={() => {
                      setIsDeleted(true);
                      navigate(ROUTES.letter, { state: { focusHeading: true } });
                    }}
                  />
                )}
              </WithEntries>
            )}
            {isKnown && !isLetter && (isWriting || !isEmpty) && (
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
