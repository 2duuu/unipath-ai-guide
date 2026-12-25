/** What the account keeps: the latest comparison and the finished quizzes. Contract: docs/contracts.md */
import api, { authHeaders, handleApiError } from '@/services/api';
import type { ComparisonData } from '@/types/quiz';

const LATEST = '/api/quiz/latest-results';

export interface AccountResults {
  /** All null when nothing is saved. */
  saved_at: string | null;
  comparison: ComparisonData | null;
  snapshot: string | null;
}

const request = async <T>(method: 'get' | 'put' | 'delete', url: string, data?: object): Promise<T> => {
  try {
    return (await api.request<T>({ method, url, data, headers: authHeaders() })).data;
  } catch (error) {
    return handleApiError(error);
  }
};

export const loadLatestResults = () => request<AccountResults>('get', LATEST);
export const saveLatestResults = (snapshot: string) => request<{ saved_at: string; comparison: ComparisonData }>('put', LATEST, { snapshot });
export const deleteLatestResults = () => request<{ deleted: boolean }>('delete', LATEST);

/** A quiz in the account's history (attempts) or under "AI results" (results). */
export const deleteSavedQuiz = (list: 'attempts' | 'results', id: number) =>
  request<{ deleted: boolean }>('delete', `/api/quiz/${list}/${id}`);
