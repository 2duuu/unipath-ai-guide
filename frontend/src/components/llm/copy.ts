/** All visible text of the "Explain these results" panel. */
export const EXPLANATION_COPY = {
  explain: 'Explain these results',
  loading: 'Preparing your explanation…',
  heading: 'Why these universities',
  whyItFits: 'Why it fits',
  tradeoffs: 'Tradeoffs',
  missingData: 'Missing information',
  evidence: 'What this is based on',
  notVerified: 'Not verified',
  verified: 'Verified',
  retry: 'Try again',
  disclaimer: 'These are preference matches, not predictions of admission.',
  method: {
    llm: 'Written by AI from your quiz results',
    deterministic: 'Generated from your match scores, without AI',
  },
  fallback: {
    budget_exceeded: "You have used this month's AI explanations.",
    provider_unavailable: 'The AI explanation is unavailable right now.',
    invalid_output: 'The AI explanation is unavailable right now.',
  },
  errors: {
    signIn: 'Please sign in again to see this explanation.',
    notIncluded: 'Your package does not include explanations.',
    notFound: 'We could not find this quiz result.',
    generic: 'We could not prepare your explanation. Please try again.',
  },
} as const;
