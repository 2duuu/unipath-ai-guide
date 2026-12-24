/**
 * API client for LLM-backed features. Contract: docs/contracts.md
 */
import { getCopy } from '@/i18n';
import { tabToken } from '@/services/tabSignIn';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export type FallbackReason =
  | 'disabled'
  | 'budget_exceeded'
  | 'provider_unavailable'
  | 'invalid_output'
  | 'insufficient_evidence';

export interface ExplanationStatement {
  text: string;
  evidence_ids: string[];
}

export interface UniversityExplanation {
  rank: number;
  university_id: number | null;
  university_name: string;
  reasons: ExplanationStatement[];
  tradeoffs: ExplanationStatement[];
  missing_data: string[];
}

export interface ExplanationEvidence {
  id: string;
  label: string;
  value: string;
  source: string | null;
  retrieved_at: string | null;
  verified: boolean;
}

export interface ExplainResultsResponse {
  schema_version: '1';
  quiz_result_id: number;
  method: 'llm' | 'deterministic';
  fallback_reason: FallbackReason | null;
  summary: ExplanationStatement;
  universities: UniversityExplanation[];
  evidence: ExplanationEvidence[];
}

const errorMessage = (status: number): string => {
  const { errors } = getCopy().explanation;
  if (status === 401) return errors.signIn;
  if (status === 403) return errors.notIncluded;
  if (status === 404) return errors.notFound;
  return errors.generic;
};

/** Explain one of the current user's saved quiz results. */
export async function explainResults(quizResultId: number): Promise<ExplainResultsResponse> {
  const token = tabToken();
  if (!token) {
    throw new Error(getCopy().explanation.errors.signIn);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/llm/explain-results`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ quiz_result_id: quizResultId }),
    });
  } catch {
    throw new Error(getCopy().explanation.errors.generic);
  }

  if (!response.ok) {
    throw new Error(errorMessage(response.status));
  }
  try {
    return await response.json();
  } catch {
    throw new Error(getCopy().explanation.errors.generic);
  }
}
