/** "Documents": the checklist of each application, and the place for document review, which comes later. Contract: docs/decisions/0024-document-checklist.md */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { SignInLink, WithEntries } from '@/components/applications/Account';
import { Checklist, DOCUMENTS_HEADING } from '@/components/applications/Checklist';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy } from '@/i18n';
import { useApplicationsState } from '@/lib/applications';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import '@/components/applications/applications.css';

export default function Documents() {
  const { applications, documents: t, services } = useCopy();
  const { user, loading } = useAuth();
  const { state, key } = useLocation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { entries } = useApplicationsState();
  /** Without the package and with nothing saved, the page is only a locked box. Until that is known, nothing shows that may go away. */
  const showsReview = !loading && (!user || (entries && (entries.can_edit || entries.applications.length + entries.documents.length > 0)));
  const [isAsked, setIsAsked] = useState(false);

  useEffect(() => setSignInReason(null), []); // an earlier sign-in was not completed
  useEffect(() => {
    if (state?.focusHeading) headingRef.current?.focus();
  }, [state]);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main className="applications documents flex-1 w-full">
        {user && <p><Link to={ROUTES.applications}><span aria-hidden="true">← </span>{applications.title}</Link></p>}
        <h1 id={DOCUMENTS_HEADING} ref={headingRef} tabIndex={-1}>{t.title}</h1>
        <p>{t.intro}</p>
        {loading ? <p role="status">{applications.loading}</p> : user ? (
          <WithEntries key={`${user.id}-${key}`} from="documents">
            {(entries) => <Checklist entries={entries} asked={typeof state?.application === 'number' ? state.application : null} />}
          </WithEntries>
        ) : (
          <div className="applications-box">
            <p>{t.signInHint}</p>
            <p><SignInLink from="documents">{applications.signIn}</SignInLink></p>
          </div>
        )}
        {/* It takes no file. */}
        {showsReview && <section className="applications-box documents-review" aria-labelledby="document-review">
          <h2 id="document-review">{t.review}</h2>
          <p>{t.writingHelp.before}<Link to={ROUTES.training} state={{ focusHeading: true }}>{services.names.cv_letters}</Link>{t.writingHelp.after}</p>
          <button type="button" className="applications-button" onClick={() => setIsAsked(true)}>{t.upload}</button>
          <p role="status">{isAsked && t.notAvailable}</p>
        </section>}
      </main>
      <Footer />
    </div>
  );
}
