/**
 * Application route paths.
 *
 * The site uses English paths. The earlier Romanian paths stay reachable
 * through LEGACY_REDIRECTS so existing bookmarks and links keep working.
 */
export const ROUTES = {
  home: "/",
  howItWorks: "/how-it-works",
  quiz: "/quiz",
  packages: "/packages",
  checkout: "/packages/checkout",
  universities: "/universities",
  compare: "/compare",
  contact: "/contact",
  account: "/account",
  applications: "/applications",
  documents: "/documents",
  training: "/cv-and-letter-training",
  cv: "/cv-and-letter-training/cv",
  letter: "/cv-and-letter-training/motivation-letter",
  recommendation: "/cv-and-letter-training/recommendation-letter",
  costs: "/cost-calculator",
  login: "/login",
  signup: "/signup",
} as const;

export const LEGACY_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = [
  { from: "/cum-functioneaza", to: ROUTES.howItWorks },
  { from: "/pachete", to: ROUTES.packages },
  { from: "/pachete/checkout", to: ROUTES.checkout },
  { from: "/facultati", to: ROUTES.universities },
  { from: "/cont", to: ROUTES.account },
];

export const checkoutPath = (packageTier: string, fromTier: string) =>
  `${ROUTES.checkout}?package=${packageTier}&from=${fromTier}`;
