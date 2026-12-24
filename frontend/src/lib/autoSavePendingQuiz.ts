/**
 * Auto-save helper for pending quiz data after authentication
 */

import { loadPendingQuiz, clearPendingQuiz } from './pendingQuiz';
import { saveQuizAttempt } from '@/services/api';
import { savedAttempt } from './savedAttempt';
import { getCopy } from '@/i18n';

export interface AutoSaveResult {
  success: boolean;
  message: string;
  error?: string;
}

/**
 * Automatically save pending quiz data after the user signs in. The backend
 * takes the owner from the access token.
 * @returns Result object with success status and message
 */
export async function autoSavePendingQuiz(): Promise<AutoSaveResult> {
  const en = getCopy();
  try {
    // Load pending quiz data
    const pendingData = loadPendingQuiz();
    
    if (!pendingData) {
      return {
        success: false,
        message: en.quiz.noPendingQuiz,
      };
    }

    // Save to backend
    await saveQuizAttempt(savedAttempt(pendingData));

    // Clear pending data after successful save
    clearPendingQuiz();

    // Dispatch event to refresh quiz results in Account page
    window.dispatchEvent(new CustomEvent('quizSaved'));

    return {
      success: true,
      message: en.quiz.savedToProfile(pendingData.quizType),
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : en.common.unknownError;
    console.error('Auto-save pending quiz error:', error);
    
    // Keep the pending data in localStorage for potential retry
    return {
      success: false,
      message: en.quiz.saveFailed(errorMessage),
      error: errorMessage,
    };
  }
}
