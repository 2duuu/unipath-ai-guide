/** The one list of services and what each package includes (docs/decisions/0026-one-list-of-services.md). */
import type { Copy } from "@/i18n";
import compared from "@/lib/comparisonLimits.json";
import limits from "@/lib/costLimits.json";
import { PACKAGE_DETAILS, PackageTier, isUpgrade } from "@/lib/packages";
import list from "@/lib/services.json";

export type ServiceId = keyof Copy["services"]["names"] | "applications" | "documents";
export interface Service {
  id: ServiceId;
  package: PackageTier;
  status: "available" | "coming_soon";
  path: string | null;
}
export const SERVICES = list as Service[];
const TIERS = Object.values(PackageTier); // from the lowest to the highest

export const packageName = (copy: Copy, tier: PackageTier) =>
  tier === PackageTier.FREE ? copy.common.free : PACKAGE_DETAILS[tier].name;

/** The two services with a page of their own title have that title everywhere. */
export const serviceName = (copy: Copy, id: ServiceId) =>
  id === "applications" || id === "documents" ? copy[id].title : copy.services.names[id];

export const isLocked = (service: Service, tier: PackageTier) => isUpgrade(tier, service.package);

/** One line of what a package includes. */
export interface PackageLine {
  text: string;
  /** What the service does, if the name does not say it. */
  about?: string;
  soon: boolean;
}

/** How much of the cost calculator a package has. null: unlimited (docs/decisions/0040-two-packages.md). */
export const COST_LIMITS: Record<PackageTier, { estimates: number | null; exports: number | null }> = limits;
function costLimits(copy: Copy, tier: PackageTier): string {
  const { estimates, exports } = COST_LIMITS[tier];
  return estimates === null || exports === null ? copy.services.costUnlimited : copy.services.costLimits(estimates, exports);
}

/** What this package adds to the one below it. */
function ownLines(copy: Copy, tier: PackageTier): PackageLine[] {
  const plain = (text: string) => ({ text, soon: false });
  return [
    ...SERVICES.filter((service) => service.package === tier).map(({ id, status }) => ({
      text: serviceName(copy, id),
      about: id === "compare" ? copy.services.compareAbout(compared.free.at_once, compared.free.in_total) : (copy.services.about as Partial<Record<ServiceId, string>>)[id],
      soon: status === "coming_soon",
    })),
    ...(tier === PackageTier.FREE ? [plain(copy.services.explanations)] : []),
    ...(tier === PackageTier.APPLICATION_PREP ? [plain(copy.services.comparedAtOnce(compared[tier].at_once))] : []),
    plain(costLimits(copy, tier)),
  ];
}

export function packageLines(copy: Copy, tier: PackageTier): PackageLine[] {
  const below = TIERS[TIERS.indexOf(tier) - 1];
  const everything = below ? [{ text: copy.services.everythingIn(packageName(copy, below)), soon: false }] : [];
  return [...everything, ...ownLines(copy, tier)];
}

/** What a student gains or loses between two packages. */
export const linesBetween = (copy: Copy, lower: PackageTier, higher: PackageTier) =>
  TIERS.filter((tier) => isUpgrade(lower, tier) && !isUpgrade(higher, tier))
    .flatMap((tier) => ownLines(copy, tier));

/** A package cannot be chosen while no service that it adds is ready. */
export const isPackageSoon = (tier: PackageTier) => SERVICES.filter((service) => service.package === tier).every(({ status }) => status === "coming_soon");
