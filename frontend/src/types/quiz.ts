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
  duration_years: number | null;
  language: string | null;
  /** null: no tuition in the catalog has a recorded source. */
  tuition_annual: number | null;
  match_score: number;
  match_type: 'safety' | 'target' | 'reach';
  reasoning: string;
  /** Explanation per interface language ({ en, ro }); may be missing. */
  reasoning_translations?: Record<string, string>;
  strength_rating: number;
  field: string;
}

/** Contract for the types below: "Program comparison and exports" in docs/contracts.md. */
export interface ComparisonComponent {
  id: string;
  points: number;
  max_points: number;
  status: 'scored' | 'neutral' | 'not_scored';
  note: string | null;
}

export interface ComparisonPoint {
  code: string;
  params: Record<string, string | number>;
}

export interface ComparisonFact {
  value: string | number | null;
  status: 'verified' | 'not_verified' | 'unknown';
  source_url: string | null;
  retrieved_at: string | null;
  academic_year: string | null;
}

export interface ComparisonProgram {
  rank: number;
  program_id: number;
  program_name: string;
  university_id: number;
  university_name: string;
  field: string;
  match_score: number;
  components: ComparisonComponent[];
  strengths: ComparisonPoint[];
  weaknesses: ComparisonPoint[];
  facts: Record<string, ComparisonFact>;
  official_url: string | null;
}

export interface ComparisonData {
  schema_version: string;
  scoring_version: string;
  /** Every program that matched, not only the ones listed. */
  total: number;
  programs: ComparisonProgram[];
}

export interface ComparisonExport extends ComparisonData {
  format: 'pdf' | 'xlsx';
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
  /** The version of the quiz that gave the result. The backend reads a missing one as 1. */
  quiz_version?: number;
}

/** One saved result from GET /api/quiz/results. */
export interface SavedQuizResult {
  id: number;
  quiz_type: string;
  quiz_version?: number;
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
  /** Sent back with the answers, so they are read by the same version. */
  quiz_version: number;
}

export interface InitialSubmitRequest {
  answers: Answer[];
  /** The version of the questions. The backend reads a missing one as 1. */
  quiz_version?: number;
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
  /** The full quiz's version is in the profile token. */
  quiz_version?: undefined;
}

export interface ExtendedSubmitRequest {
  answers: Answer[];
}

export interface ExtendedSubmitResponse {
  profile_id: number;
  match_type: 'program';
  matches: ProgramMatch[];
  comparison: ComparisonData;
  /** Signed results for exports. Keep it in memory only. */
  snapshot: string;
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
