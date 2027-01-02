/** The pairs of programs that a free student compared. Contract: "How many times" in docs/decisions/0040-two-packages.md */
import api, { authHeaders, handleApiError } from '@/services/api';

export interface CountedPairs {
  /** null: unlimited. */
  limit: number | null;
  /** IDs, the lower one first. */
  pairs: [number, number][];
}

export async function getComparisons(): Promise<CountedPairs> {
  try {
    return (await api.get<CountedPairs>('/api/comparisons', { headers: authHeaders() })).data;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function addComparison(programIds: number[]): Promise<CountedPairs> {
  try {
    return (await api.post<CountedPairs>('/api/comparisons', { program_ids: programIds }, { headers: authHeaders() })).data;
  } catch (error) {
    return handleApiError(error);
  }
}
