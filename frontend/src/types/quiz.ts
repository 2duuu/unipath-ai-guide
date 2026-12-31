/**
 * TypeScript types for UniHub Quiz and API integration
 */

export interface Question {
  id: string;
  question: string;
  type: 'choice' | 'multiple_choice' | 'text' | 'number' | 'range' | 'fields' | 'grades' | 'languages' | 'place';
  field: string;
  options?: string[];
  /** Option labels in the requested language, keyed by option id. */
  labels?: Record<string, string>;
  descriptions?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
  /** Quiz version 2 only, from here on. Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md */
  optional?: boolean;
  max_selections?: number;
  /** Options that cannot be combined with others. */
  exclusive?: string[];
  max_length?: number;
  /** Results to choose from, by diploma, and their labels. */
  ranges?: Record<string, string[]>;
  range_labels?: Record<string, Record<string, string>>;
  levels?: string[];
  cities?: string[];
}

export interface FieldsAnswer { options: string[]; main: string }
/** `range` is missing for a diploma without ranges, or while the student has not chosen one. */
export interface GradesAnswer { diploma: string; range?: string }
export interface LanguageLevel { language: string; level: string }
export interface PlaceAnswer { kind: string; cities?: string[] }

/** A single quiz answer: an option ID, several option IDs, free text or a number; version 2 has the other forms too. */
export type AnswerValue = string | number | string[] | FieldsAnswer | GradesAnswer | LanguageLevel[] | PlaceAnswer;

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
  /** Version 2: null unless scored. */
  points: number | null;
  /** null: not in the student's package, or nothing to score without it. */
  max_points: number | null;
  /** The points are in a higher package. */
  locked?: true;
  /** Version 1: scored, neutral or not_scored. Version 2: scored, unknown or not_asked. */
  status: 'scored' | 'neutral' | 'not_scored' | 'unknown' | 'not_asked';
  /** Version 1 only. */
  note?: string | null;
}

export interface ComparisonPoint {
  code: string;
  params: Record<string, string | number>;
}

/** A deadline of the catalog (docs/decisions/0037-real-programs-in-the-catalog.md). */
export interface KnownDeadline {
  start: 'september' | 'february';
  who: 'eu_eea' | 'other' | 'everyone';
  round: 'early' | 'regular';
  /** YYYY-MM-DD, or `month_day` (MM-DD) if the university's page has no year. */
  date?: string;
  month_day?: string;
  /** In the same form as the last day. */
  opens?: string;
  /** Only for students who want this from the university. */
  if?: 'housing';
}

/** A fact with several details. Its name says which it has. */
export interface FactDetails {
  amount?: number;
  includes_ticket?: boolean;
  count?: number;
  selection?: boolean;
  accepted?: ('real' | 'uman')[];
  theoretical_only?: boolean;
  /** ISO 639 code. */
  language?: string;
  level?: string;
}
export type FactValue = string | number | boolean | KnownDeadline[] | FactDetails;

export interface ComparisonFact {
  value: FactValue | null;
  /** `sample`: invented, for trying quiz version 2. */
  status: 'verified' | 'not_verified' | 'sample' | 'unknown';
  source_url: string | null;
  retrieved_at: string | null;
  academic_year: string | null;
}

/** The parts that match and those that do not, from the server when it leaves out the points. */
export interface CriteriaFit { matches: string[]; mismatches: string[] }

/** What the student's package includes (docs/decisions/0027-free-and-full-comparison.md). */
export type Access = 'basic' | 'full';

export interface ComparisonProgram {
  /** Version 2: null without a score. */
  rank: number | null;
  program_id: number;
  program_name: string;
  university_id: number;
  university_name: string;
  field: string | null;
  match_score: number | null;
  components: ComparisonComponent[];
  /** Version 1 only. */
  strengths?: ComparisonPoint[];
  weaknesses?: ComparisonPoint[];
  /** Version 2 only, as in its results. */
  coverage?: { known: number; answered: number };
  fit?: CriteriaFit;
  grades?: string | null;
  notices?: string[];
  sample_data?: boolean;
  facts: Record<string, ComparisonFact>;
  official_url: string | null;
}

export interface ComparisonData {
  /** "1" for quiz version 1, "2" for version 2 (docs/decisions/0019-quiz-v2-comparison.md). */
  schema_version: string;
  /** Not in the export. */
  access?: Access;
  scoring_version: string;
  /** Every program that matched, not only the ones listed. In version 2 those with a score. */
  total: number;
  /** Version 2 only. */
  total_unranked?: number;
  in_file?: { ranked: number; unranked: number };
  programs: ComparisonProgram[];
}

export interface ComparisonExport extends ComparisonData {
  format: 'pdf' | 'xlsx';
}

export type Match = UniversityMatch | ProgramMatch;

/** One part of a version 2 score. `points` is null unless it is scored. */
export interface CriteriaPart {
  id: string;
  points: number | null;
  max_points: number | null;
  locked?: true;
  status: 'scored' | 'unknown' | 'not_asked';
}

interface CriteriaBase {
  university_name: string;
  university_location: string;
  /** null without enough information. */
  rank: number | null;
  match_score: number | null;
  coverage: { known: number; answered: number };
  components: CriteriaPart[];
  fit?: CriteriaFit;
  grades: string | null;
  notices: string[];
  /** Some of the values are invented. */
  sample_data: boolean;
}

export interface CriteriaUniversity extends CriteriaBase {
  university_id: number;
  matching_programs: number;
  best_program: { program_id: number; program_name: string; degree_level: string; field: string };
}

export interface CriteriaProgram extends CriteriaBase {
  program_id: number;
  program_name: string;
  degree_level: string;
  duration_years: number | null;
  language: string | null;
  /** Not in results from before the deadlines were known. */
  application_deadlines?: KnownDeadline[] | null;
}

export type CriteriaResult = CriteriaUniversity | CriteriaProgram;

/** Results of quiz version 2. */
export interface CriteriaResults {
  access?: Access;
  scoring_version: string;
  matches: CriteriaResult[];
  unranked: CriteriaResult[];
  filtered: { filter: string; removed: number; only: number }[];
  /** Quick quiz only. */
  without_programs?: number;
}

export const isCriteriaResults = (data: object): data is CriteriaResults => 'scoring_version' in data;

/** What a saved attempt needs from a match of any version. */
export interface SavedMatch { university_name: string; program_name?: string; match_score: number | null }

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
export const matchListName = (match: SavedMatch): string => match.university_name || match.program_name || "";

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

export type InitialCriteriaResponse = CriteriaResults & Pick<InitialSubmitResponse, 'profile_id' | 'profile_token' | 'match_type'>;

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

export type ExtendedCriteriaResponse = CriteriaResults & Pick<ExtendedSubmitResponse, 'profile_id' | 'match_type' | 'comparison' | 'snapshot'>;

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
