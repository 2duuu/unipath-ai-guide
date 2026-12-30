/**
 * Package utilities and types for frontend
 */

export enum PackageTier {
  FREE = 'free',
  DECISION_CLARITY = 'decision_clarity',
  APPLICATION_PREP = 'application_prep',
  GUIDED_SUPPORT = 'guided_support',
}

export enum PackageFeature {
  BASIC_QUIZ = 'basic_quiz',
  UNIVERSITY_RECOMMENDATIONS = 'university_recommendations',
  RANKED_RECOMMENDATIONS = 'ranked_recommendations',
  ADVANCED_AI_COMPARISONS = 'advanced_ai_comparisons',
  TRADEOFF_ANALYSIS = 'tradeoff_analysis',
  REQUIREMENTS_FIT_CHECK = 'requirements_fit_check',
  PDF_SUMMARY = 'pdf_summary',
  COMPARISON_EXPORT = 'comparison_export',
  UNLIMITED_AI_CHAT = 'unlimited_ai_chat',
  COST_CALCULATOR = 'cost_calculator',
  APPLICATION_STRATEGY = 'application_strategy',
  DEADLINE_TIMELINE = 'deadline_timeline',
  MOTIVATION_LETTER_TRAINING = 'motivation_letter_training',
  CV_TRAINING = 'cv_training',
  AI_FEEDBACK = 'ai_feedback',
  VIDEO_COUNSELING = 'video_counseling',
  HUMAN_GUIDANCE = 'human_guidance',
  DOCUMENT_CHECKS = 'document_checks',
  SUBMISSION_PREP = 'submission_prep',
  DEADLINE_TRACKING = 'deadline_tracking',
  PEER_INSIGHTS = 'peer_insights',
}

export interface PackageInfo {
  package_tier: PackageTier;
  purchased_at: string | null;
  expires_at: string | null;
  features: PackageFeature[];
}

export interface PackageDetails {
  name: string;
  price: string;
  tier: PackageTier;
}

export const PACKAGE_DETAILS: Record<PackageTier, PackageDetails> = {
  [PackageTier.FREE]: {
    name: 'Free',
    price: '0',
    tier: PackageTier.FREE,
  },
  [PackageTier.DECISION_CLARITY]: {
    name: 'Choose Confidently',
    price: '36.30',
    tier: PackageTier.DECISION_CLARITY,
  },
  [PackageTier.APPLICATION_PREP]: {
    name: 'Prepare to Apply',
    price: '121',
    tier: PackageTier.APPLICATION_PREP,
  },
  [PackageTier.GUIDED_SUPPORT]: {
    name: 'Apply with Support',
    price: '484',
    tier: PackageTier.GUIDED_SUPPORT,
  },
};

/** From this package on, the comparison is full (docs/decisions/0027-free-and-full-comparison.md). */
export const FULL_COMPARISON_PACKAGE = PACKAGE_DETAILS[PackageTier.DECISION_CLARITY].name;

export function hasFeature(packageInfo: PackageInfo, feature: PackageFeature): boolean {
  return packageInfo.features.includes(feature);
}

export function canDownloadPDF(packageInfo: PackageInfo): boolean {
  return hasFeature(packageInfo, PackageFeature.PDF_SUMMARY);
}

// Package tier hierarchy (lower number = lower tier)
const TIER_HIERARCHY: Record<PackageTier, number> = {
  [PackageTier.FREE]: 0,
  [PackageTier.DECISION_CLARITY]: 1,
  [PackageTier.APPLICATION_PREP]: 2,
  [PackageTier.GUIDED_SUPPORT]: 3,
};

export function isUpgrade(currentTier: PackageTier, newTier: PackageTier): boolean {
  return TIER_HIERARCHY[newTier] > TIER_HIERARCHY[currentTier];
}

export function isDowngrade(currentTier: PackageTier, newTier: PackageTier): boolean {
  return TIER_HIERARCHY[newTier] < TIER_HIERARCHY[currentTier];
}

export function getNextTierUp(currentTier: PackageTier): PackageTier | null {
  const currentLevel = TIER_HIERARCHY[currentTier];
  const nextTier = Object.entries(TIER_HIERARCHY).find(
    ([_, level]) => level === currentLevel + 1
  );
  return nextTier ? (nextTier[0] as PackageTier) : null;
}
