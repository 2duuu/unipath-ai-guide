/** The link to "My applications", with a lock when the package does not include it. Contract: docs/decisions/0025-navbar-order-and-profile-panel.md */
import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useCopy } from '@/i18n';
import { useApplicationsState } from '@/lib/applications';
import { ROUTES } from '@/lib/routes';
import { SERVICES, packageName } from '@/lib/services';

const PACKAGE = SERVICES.find(({ id }) => id === 'applications').package;

/** `children` is an icon before the name. The page's heading gets focus. */
export function ApplicationsLink({ className, onClick, children }: {
  className?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children?: ReactNode;
}) {
  const copy = useCopy();
  const { entries } = useApplicationsState();
  const { title } = copy.applications;
  const name = packageName(copy, PACKAGE);
  // Not known yet is not locked.
  const isLocked = entries?.can_edit === false;
  return (
    <Link
      to={ROUTES.applications}
      state={{ focusHeading: true }}
      className={className}
      aria-label={isLocked ? copy.services.includedIn(title, name) : undefined}
      onClick={onClick}
    >
      {children}
      {/* Where both do not fit on one line, the package goes below the name. */}
      <span>
        {title}{' '}
        {isLocked && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-normal text-slate-600">
            <Lock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
            {name}
          </span>
        )}
      </span>
    </Link>
  );
}
