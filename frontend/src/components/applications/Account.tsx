/** What the pages with the student's entries share: loading them, a failure, and the way to sign in and back. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useApplications } from '@/hooks/use-applications';
import { useCopy } from '@/i18n';
import { loadApplications } from '@/lib/applications';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import type { Entries } from '@/services/applications';

/** The page to which the student comes back. */
export type From = 'applications' | 'documents' | 'training' | 'cv' | 'letter' | 'recommendation' | 'costs';

export function SignInLink({ from, children }: { from: From; children: string }) {
  return <Link to={ROUTES.login} onClick={() => setSignInReason(from)}>{children}</Link>;
}

/** Instead of what the package does not include. */
export function LockedBox({ children }: { children: ReactNode }) {
  return (
    <div className="applications-box applications-locked">
      <Lock aria-hidden="true" />
      <div>
        <p>{children}</p>
        <p><Link to={ROUTES.packages}>{useCopy().applications.seePackages}</Link></p>
      </div>
    </div>
  );
}

/** Give it the account as its key. */
export function WithEntries({ from, children }: { from: From; children: (entries: Entries) => ReactNode }) {
  const copy = useCopy();
  const t = copy.applications;
  const { entries, failure } = useApplications();
  return (
    <>
      {failure && (
        <div role="alert" className="applications-alert">
          <p>{t.failures.load} {failure === 'signIn' && t.failures.signIn}</p>
          {failure === 'signIn'
            ? <p><SignInLink from={from}>{copy.nav.logIn}</SignInLink></p>
            : <button type="button" className="applications-button" onClick={() => void loadApplications()}>{copy.common.tryAgain}</button>}
        </div>
      )}
      {!entries && !failure && <p role="status">{t.loading}</p>}
      {entries && children(entries)}
    </>
  );
}
