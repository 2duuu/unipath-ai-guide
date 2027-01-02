/** Keeps the number compared side by side equal to what the student's package has (docs/decisions/0040-two-packages.md). */
import { COMPARISON_LIMITS, programSelection, universitySelection } from '@/lib/comparison/selection';
import { PackageTier } from '@/lib/packages';
import { getPackageInfo } from '@/services/packages';

/** Someone is signed in. */
let isSignedIn = false;
/** The latest question. The answer to an earlier one can be about another package or student. */
let latest = 0;

const apply = (tier: PackageTier) => {
  const max = (COMPARISON_LIMITS[tier] ?? COMPARISON_LIMITS[PackageTier.FREE]).at_once;
  programSelection.setMax(max);
  universitySelection.setMax(max);
};

/** After a sign-in, and when the package changes. Without an answer the limit is that of a free student. */
export async function askComparisonLimit(): Promise<void> {
  isSignedIn = true;
  const own = ++latest;
  try {
    const { package_tier: tier } = await getPackageInfo();
    if (own === latest) apply(tier);
  } catch {
    if (own === latest) apply(PackageTier.FREE);
  }
}

/** After a sign-out. */
export function resetComparisonLimit(): void {
  isSignedIn = false;
  latest += 1;
  apply(PackageTier.FREE);
}

window.addEventListener('packageUpdated', () => {
  if (isSignedIn) void askComparisonLimit();
});
