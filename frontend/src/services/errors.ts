/**
 * What to tell the student when the backend answers with an error.
 * 5xx responses never show the server's text (docs/decisions/0009).
 */
import { getCopy } from '@/i18n';

export const isServerError = (status?: number): boolean => status !== undefined && status >= 500;

/** Error for a failed fetch response: the server's reason for a 4xx, or the fallback. */
export async function responseError(
  response: Response,
  fallback: string,
  readReason: (payload: unknown, fallback: string) => string = detailOf,
): Promise<Error> {
  if (isServerError(response.status)) return new Error(getCopy().common.genericError);
  const payload: unknown = await response.json().catch(() => null);
  return new Error(readReason(payload, fallback));
}

function detailOf(payload: unknown, fallback: string): string {
  const detail = (payload as { detail?: unknown } | null)?.detail;
  return typeof detail === 'string' && detail ? detail : fallback;
}
