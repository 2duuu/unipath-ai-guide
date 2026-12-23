/**
 * TypeScript types for UniHub Quiz and API integration
 */

export interface Question {
  id: string;
  question: string;
  type: 'choice' | 'multiple_choice' | 'text' | 'number' | 'range';
  field: string;
  options?: string[];
  /** Option labels in the requested language, keyed by option id. */
  labels?: Record<string, string>;
  descriptions?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
}

/** A single quiz answer: an option ID, several option IDs, free text or a number. */
export type AnswerValue = string | number | string[];

export interface Answer {
  question_id: string;
  answer: AnswerValue;
}

export interface UniversityMatch {
  university_name: string;
  location: string;
  match_score: number;
  match_type: 'safety' | 'target' | 'reach';
  reasoning: string;
  /** Explanation per interface language ({ en, ro }); may be missing. */
  reasoning_translations?: Record<string, string>;
  tuition_annual: number;
  acceptance_rate: number;
  strong_programs: string[];
  size: string;
  description: string;
}

export interface ProgramMatch {
  program_id: number;
  program_name: string;
  university_name: string;
  university_location: string;
  degree_level: string;
  duration_years: number;
  language: string;
  tuition_annual: number;
  match_score: number;
  match_type: 'safety' | 'target' | 'reach';
  reasoning: string;
  /** Explanation per interface language ({ en, ro }); may be missing. */
  reasoning_translations?: Record<string, string>;
  strength_rating: number;
  field: string;
}

export type Match = UniversityMatch | ProgramMatch;

/** Body of POST /api/quiz/save-attempt. */
export interface SaveQuizAttemptRequest {
  quiz_type: 'initial' | 'extended';
  num_questions: number;
  main_match: string;
  score_percentage: number;
  matched_universities: string[];
  quiz_answers: Record<string, AnswerValue>;
}

/** One saved result from GET /api/quiz/results. */
export interface SavedQuizResult {
  id: number;
  quiz_type: string;
  main_match_field: string | null;
  compatibility_score: number | null;
  description: string | null;
  matched_universities: string[];
  matched_programs?: string[] | null;
  created_at: string;
}

/** One saved attempt from GET /api/quiz/attempts. */
export interface SavedQuizAttempt {
  id: number;
  quiz_label: string;
  quiz_type: string;
  num_questions: number;
  main_match: string;
  score_percentage: number;
  matched_universities: string[];
  created_at: string;
}

/** Name used to list a match in a saved attempt (university first, as before). */
export const matchListName = (match: Match): string =>
  match.university_name || ("program_name" in match ? match.program_name : "");

export interface InitialQuizResponse {
  questions: Question[];
}

export interface InitialSubmitRequest {
  answers: Answer[];
}

export interface InitialSubmitResponse {
  profile_id: number;
  /** Signed; needed for the full quiz and feedback. Keep it in memory only. */
  profile_token: string;
  match_type: 'university';
  matches: UniversityMatch[];
}

export interface ExtendedQuizResponse {
  questions: Question[];
}

export interface ExtendedSubmitRequest {
  answers: Answer[];
}

export interface ExtendedSubmitResponse {
  profile_id: number;
  match_type: 'program';
  matches: ProgramMatch[];
}

export interface FeedbackRequest {
  rating: number;
  helpful: boolean;
  comments?: string;
}

export interface FeedbackResponse {
  status: string;
  message: string;
}

export interface StatsResponse {
  total_profiles: number;
  total_feedback: number;
}
