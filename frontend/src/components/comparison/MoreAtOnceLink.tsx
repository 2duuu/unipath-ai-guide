/** Where the limit of a free student is: the package that compares more at a time. */
import { Link } from 'react-router-dom';
import { useCopy } from '@/i18n';
import { COMPARED_AT_ONCE } from '@/lib/comparison/selection';
import { PACKAGE_DETAILS, PackageTier } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';

export function MoreAtOnceLink({ className }: { className: string }) {
  const tier = PackageTier.APPLICATION_PREP;
  return (
    <Link to={ROUTES.packages} className={className}>
      {useCopy().comparison.moreAtOnce(COMPARED_AT_ONCE[tier], PACKAGE_DETAILS[tier].name)}
    </Link>
  );
}
