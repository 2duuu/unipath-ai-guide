/**
 * API service for UniHub backend integration
 */
import axios, { AxiosError } from 'axios';
import type {
  SaveQuizAttemptRequest,
  SavedQuizAttempt,
  SavedQuizResult,
  InitialQuizResponse,
  InitialSubmitRequest,
  InitialSubmitResponse,
  InitialCriteriaResponse,
  ExtendedQuizResponse,
  ExtendedSubmitRequest,
  ExtendedSubmitResponse,
  ExtendedCriteriaResponse,
  FeedbackRequest,
  FeedbackResponse,
  StatsResponse,
} from '@/types/quiz';
import { getCopy, getLanguage } from '@/i18n';
import { isServerError } from '@/services/errors';

// Get API base URL from env or rely on Vite proxy via relative paths
// If VITE_API_BASE_URL is provided (e.g., http://localhost:8084), use it; otherwise use relative URLs and proxy.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

// Create axios instance with default config
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000, // 30 seconds
  headers: {
    'Content-Type': 'application/json',
  },
});

/**
 * Ask for quiz content in the current interface language. Sent as a header
 * so the language never appears in URLs or server access logs.
 */
const languageHeaders = () => ({ 'Accept-Language': getLanguage() });

/** Bearer header for the saved access token, or no header when signed out. */
export const authHeaders = (): Record<string, string> => {
  const token = localStorage.getItem('access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

/** Header that identifies the quiz profile. Never put the token in a URL. */
const profileHeaders = (profileToken: string) => ({ 'X-Quiz-Profile-Token': profileToken });

const isUnauthorized = (error: unknown): boolean =>
  axios.isAxiosError(error) && error.response?.status === 401;

/** An error response from the API, with its HTTP status if there was a response. */
export class ApiError extends Error {
  /** `questionId`: the question whose answer was refused (quiz version 2). */
  constructor(message: string, readonly status?: number, readonly questionId?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

// Error handling helper
export const handleApiError = (error: unknown): never => {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError<{ detail: string | { question_id?: string } }>;
    const status = axiosError.response?.status;
    const detail = axiosError.response?.data?.detail;
    if (!isServerError(status) && detail && typeof detail === 'object') {
      // Not text for students. A refused answer names its question.
      const isRefused = typeof detail.question_id === 'string';
      throw new ApiError(
        isRefused ? getCopy().quiz.v2.invalidAnswer : getCopy().common.genericError, status, detail.question_id,
      );
    }
    const message = isServerError(status)
      ? getCopy().common.genericError
      : (detail as string) || axiosError.message || 'An error occurred';
    throw new ApiError(message, status);
  }
  throw new Error('An unexpected error occurred');
};

/**
 * Health check endpoint
 */
export const checkHealth = async () => {
  try {
    const response = await api.get('/api/health');
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Get initial quiz questions (13 questions)
 */
export const getInitialQuestions = async (): Promise<InitialQuizResponse> => {
  try {
    const response = await api.get<InitialQuizResponse>('/api/questions/initial', {
      headers: languageHeaders(),
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Submit initial quiz answers and get university matches.
 * When signed in, the backend also adds the result to the account.
 */
export const submitInitialQuiz = async (
  data: InitialSubmitRequest
): Promise<InitialSubmitResponse | InitialCriteriaResponse> => {
  const submit = (headers: Record<string, string>) =>
    api.post<InitialSubmitResponse | InitialCriteriaResponse>('/api/submit/initial', data, { headers });
  const headers = authHeaders();
  try {
    const response = await submit(headers).catch((error) => {
      // The sign-in can expire during the quiz; the student should still see matches.
      if (headers.Authorization && isUnauthorized(error)) return submit({});
      throw error;
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Get extended quiz questions (12-13 questions)
 */
export const getExtendedQuestions = async (profileToken: string): Promise<ExtendedQuizResponse> => {
  try {
    const response = await api.get<ExtendedQuizResponse>('/api/questions/extended', {
      headers: { ...languageHeaders(), ...profileHeaders(profileToken) },
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Submit extended quiz answers and get program matches
 */
export const submitExtendedQuiz = async (
  data: ExtendedSubmitRequest,
  profileToken: string
): Promise<ExtendedSubmitResponse | ExtendedCriteriaResponse> => {
  try {
    const response = await api.post<ExtendedSubmitResponse | ExtendedCriteriaResponse>('/api/submit/extended', data, {
      headers: profileHeaders(profileToken),
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Submit user feedback
 */
export const submitFeedback = async (
  feedback: FeedbackRequest,
  profileToken: string
): Promise<FeedbackResponse> => {
  try {
    const response = await api.post<FeedbackResponse>('/api/feedback', feedback, {
      headers: profileHeaders(profileToken),
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Get current user's quiz results
 */
export const getUserQuizResults = async (): Promise<{ quiz_results: SavedQuizResult[] }> => {
  try {
    const token = localStorage.getItem('access_token');
    const response = await api.get('/api/quiz/results', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Get user's saved quiz attempts
 */
export const getUserQuizAttempts = async (): Promise<{ quiz_attempts: SavedQuizAttempt[] }> => {
  try {
    const token = localStorage.getItem('access_token');
    const response = await api.get('/api/quiz/attempts', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Save a quiz attempt to user profile
 */
export const saveQuizAttempt = async (data: SaveQuizAttemptRequest): Promise<unknown> => {
  try {
    const response = await api.post('/api/quiz/save-attempt', data, { headers: authHeaders() });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

/**
 * Get database statistics
 */
export const getStats = async (): Promise<StatsResponse> => {
  try {
    const response = await api.get<StatsResponse>('/api/stats');
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
};

export default api;
