/** What the package adds to the comparison, once on the page. Contract: docs/decisions/0027-free-and-full-comparison.md */
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCopy } from '@/i18n';
import { setSignInReason } from '@/lib/keptResults';
import { FULL_COMPARISON_PACKAGE } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';

export const FULL_COMPARISON = 'full-comparison';

export function FullComparisonBox() {
  const { comparison: { full, exports } } = useCopy();
  const { user } = useAuth();
  return (
    <aside id={FULL_COMPARISON} className="comparison-full" aria-labelledby="full-comparison-title" tabIndex={-1}>
      <h3 id="full-comparison-title">{full.title}</h3>
      <p>{full.intro}</p>
      <ul>
        {full.adds.map((text) => <li key={text}><Check aria-hidden="true" /><span>{text}</span></li>)}
      </ul>
      <Link to={ROUTES.packages} className="comparison-full-link">{full.see}</Link>
      <p className="comparison-small">{full.partOf(FULL_COMPARISON_PACKAGE)} {full.stays}</p>
      {!user && (
        <p className="comparison-small">
          {full.haveIt} <Link to={ROUTES.login} onClick={() => setSignInReason('downloads')}>{exports.signIn}</Link>
        </p>
      )}
    </aside>
  );
}
