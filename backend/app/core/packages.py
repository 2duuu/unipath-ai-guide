"""
Package-based access control system for UniHub.
Defines package tiers and their associated features.
"""

from enum import Enum
from typing import List, Optional, Set


class PackageTier(str, Enum):
    """Available package tiers."""
    FREE = "free"  # Basic quiz access
    DECISION_CLARITY = "decision_clarity"  # Package 1 - Choose Confidently
    APPLICATION_PREP = "application_prep"  # Package 2 - Prepare to Apply
    GUIDED_SUPPORT = "guided_support"  # Package 3 - Apply with Support


# The one name of each package, in every language (docs/decisions/0026-one-list-of-services.md).
PACKAGE_NAMES = {
    PackageTier.FREE: "Free",
    PackageTier.DECISION_CLARITY: "Choose Confidently",
    PackageTier.APPLICATION_PREP: "Prepare to Apply",
    PackageTier.GUIDED_SUPPORT: "Apply with Support",
}

class PackageFeature(str, Enum):
    """Features available across different packages."""
    # Free features
    BASIC_QUIZ = "basic_quiz"
    UNIVERSITY_RECOMMENDATIONS = "university_recommendations"
    RANKED_RECOMMENDATIONS = "ranked_recommendations"
    
    # Package 1 - Choose Confidently
    ADVANCED_AI_COMPARISONS = "advanced_ai_comparisons"
    TRADEOFF_ANALYSIS = "tradeoff_analysis"
    # Compares the student's stated situation with verified, published requirements.
    # Never an admission probability or prediction.
    REQUIREMENTS_FIT_CHECK = "requirements_fit_check"
    PDF_SUMMARY = "pdf_summary"  # THIS IS THE KEY FEATURE
    # Program comparison as PDF, and all matched programs as Excel.
    COMPARISON_EXPORT = "comparison_export"
    UNLIMITED_AI_CHAT = "unlimited_ai_chat"
    COST_CALCULATOR = "cost_calculator"  # docs/decisions/0036-cost-calculator.md
    
    # Package 2 - Prepare to Apply
    APPLICATION_STRATEGY = "application_strategy"
    DEADLINE_TIMELINE = "deadline_timeline"
    MOTIVATION_LETTER_TRAINING = "motivation_letter_training"
    CV_TRAINING = "cv_training"
    AI_FEEDBACK = "ai_feedback"
    
    # Package 3 - Apply with Support
    VIDEO_COUNSELING = "video_counseling"
    HUMAN_GUIDANCE = "human_guidance"
    DOCUMENT_CHECKS = "document_checks"
    SUBMISSION_PREP = "submission_prep"
    DEADLINE_TRACKING = "deadline_tracking"
    PEER_INSIGHTS = "peer_insights"


# Define which features are included in each package
PACKAGE_FEATURES: dict[PackageTier, Set[PackageFeature]] = {
    PackageTier.FREE: {
        PackageFeature.BASIC_QUIZ,
        PackageFeature.UNIVERSITY_RECOMMENDATIONS,
        PackageFeature.RANKED_RECOMMENDATIONS,
    },
    PackageTier.DECISION_CLARITY: {
        # All free features
        PackageFeature.BASIC_QUIZ,
        PackageFeature.UNIVERSITY_RECOMMENDATIONS,
        PackageFeature.RANKED_RECOMMENDATIONS,
        # Plus package 1 features
        PackageFeature.ADVANCED_AI_COMPARISONS,
        PackageFeature.TRADEOFF_ANALYSIS,
        PackageFeature.REQUIREMENTS_FIT_CHECK,
        PackageFeature.PDF_SUMMARY,
        PackageFeature.COMPARISON_EXPORT,
        PackageFeature.UNLIMITED_AI_CHAT,
        PackageFeature.COST_CALCULATOR,
    },
    PackageTier.APPLICATION_PREP: {
        # All Choose Confidently features
        PackageFeature.BASIC_QUIZ,
        PackageFeature.UNIVERSITY_RECOMMENDATIONS,
        PackageFeature.ADVANCED_AI_COMPARISONS,
        PackageFeature.RANKED_RECOMMENDATIONS,
        PackageFeature.TRADEOFF_ANALYSIS,
        PackageFeature.REQUIREMENTS_FIT_CHECK,
        PackageFeature.PDF_SUMMARY,
        PackageFeature.COMPARISON_EXPORT,
        PackageFeature.UNLIMITED_AI_CHAT,
        PackageFeature.COST_CALCULATOR,
        # Plus package 2 features
        PackageFeature.APPLICATION_STRATEGY,
        PackageFeature.DEADLINE_TIMELINE,
        PackageFeature.MOTIVATION_LETTER_TRAINING,
        PackageFeature.CV_TRAINING,
        PackageFeature.AI_FEEDBACK,
    },
    PackageTier.GUIDED_SUPPORT: {
        # All Prepare to Apply features
        PackageFeature.BASIC_QUIZ,
        PackageFeature.UNIVERSITY_RECOMMENDATIONS,
        PackageFeature.ADVANCED_AI_COMPARISONS,
        PackageFeature.RANKED_RECOMMENDATIONS,
        PackageFeature.TRADEOFF_ANALYSIS,
        PackageFeature.REQUIREMENTS_FIT_CHECK,
        PackageFeature.PDF_SUMMARY,
        PackageFeature.COMPARISON_EXPORT,
        PackageFeature.UNLIMITED_AI_CHAT,
        PackageFeature.COST_CALCULATOR,
        PackageFeature.APPLICATION_STRATEGY,
        PackageFeature.DEADLINE_TIMELINE,
        PackageFeature.MOTIVATION_LETTER_TRAINING,
        PackageFeature.CV_TRAINING,
        PackageFeature.AI_FEEDBACK,
        # Plus package 3 features
        PackageFeature.VIDEO_COUNSELING,
        PackageFeature.HUMAN_GUIDANCE,
        PackageFeature.DOCUMENT_CHECKS,
        PackageFeature.SUBMISSION_PREP,
        PackageFeature.DEADLINE_TRACKING,
        PackageFeature.PEER_INSIGHTS,
    },
}


# How many estimates of the cost calculator can be saved, and how many files can be exported in total. None: unlimited.
# The texts take them from frontend/src/lib/costLimits.json (docs/decisions/0036-cost-calculator.md).
COST_LIMITS: dict[PackageTier, dict[str, Optional[int]]] = {
    PackageTier.FREE: {"estimates": 0, "exports": 0},
    PackageTier.DECISION_CLARITY: {"estimates": 3, "exports": 3},
    PackageTier.APPLICATION_PREP: {"estimates": 10, "exports": 10},
    PackageTier.GUIDED_SUPPORT: {"estimates": None, "exports": None},
}


def has_feature_access(package: PackageTier, feature: PackageFeature) -> bool:
    """Check if a package tier includes access to a specific feature."""
    return feature in PACKAGE_FEATURES.get(package, set())


def get_package_features(package: PackageTier) -> List[PackageFeature]:
    """Get all features available for a package tier, sorted by value for deterministic output."""
    return sorted(PACKAGE_FEATURES.get(package, set()), key=lambda f: f.value)


def can_download_pdf(package: PackageTier) -> bool:
    """
    Check if user with given package can download PDF summaries.
    This is a helper for the specific feature you mentioned.
    """
    return has_feature_access(package, PackageFeature.PDF_SUMMARY)
