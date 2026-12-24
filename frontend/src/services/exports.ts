/**
 * Export data for the PDF and Excel files. The server decides who may have it.
 * Contract: docs/contracts.md
 */
import api, { ApiError, authHeaders, handleApiError } from '@/services/api';
import { getCopy } from '@/i18n';
import type { ComparisonExport } from '@/types/quiz';

export interface ComparisonExportRequest {
  format: 'pdf' | 'xlsx';
  snapshot: string;
  /** Required for pdf, not allowed for xlsx. */
  program_ids?: number[];
}

export async function requestComparisonExport(request: ComparisonExportRequest): Promise<ComparisonExport> {
  const headers = authHeaders();
  if (!headers.Authorization) throw new ApiError(getCopy().comparison.exports.errors.signIn, 401);
  try {
    const response = await api.post<ComparisonExport>('/api/exports/comparison', request, { headers });
    return response.data;
  } catch (error) {
    return handleApiError(error);
  }
}
