/** The university catalog. Contract: docs/contracts.md */
import type { ComparisonFact, KnownDeadline } from '@/types/quiz';

// Same rule as api.ts: relative URLs (and the proxy) when VITE_API_BASE_URL is unset.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export interface University {
  id: number;
  name: string;
  name_en: string;
  city: string;
  country: string;
  description: string;
  /** Description per interface language ({ en, ro }); may be missing. */
  description_translations?: Record<string, string>;
  tuition_annual_eur: number | null;
  tuition_annual_ron: number | null;
  acceptance_rate: number | null;
  student_count: number | null;
  type: string;
  programs_count: number;
  program_fields: string[];
  /** By name. Contract: docs/decisions/0023-track-deadline.md */
  programs: { id: number; name: string; application_deadlines?: KnownDeadline[] | null }[];
  website: string;
  national_rank: number | null;
  comparison: { facts: Record<string, ComparisonFact>; official_url: string | null };
}

export async function getUniversities(): Promise<University[]> {
  const response = await fetch(`${API_BASE_URL}/api/universities`);
  if (!response.ok) throw new Error('Failed to fetch universities');
  const data = await response.json();
  return data.universities || [];
}
