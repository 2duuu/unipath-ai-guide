/**
 * The interface text that docs/decisions/0018-quiz-v2-pages.md puts under `quiz.v2`. The tests read
 * it through this type, so that they compile and fail one by one while the text does not exist yet.
 */
type Count = (n: number) => string;
export type V2Copy = Record<
  | "skip" | "mainField" | "gradeRange" | "gradeRangeMissing" | "noLevel" | "clearAnswer" | "cities" | "scoreMeaning" | "sampleNotice"
  | "noneRanked" | "noMatch" | "unrankedTitle" | "unrankedIntro" | "filteredTitle" | "coverageNone" | "matches"
  | "mismatches" | "unknowns" | "sampleTag" | "allCriteria" | "invalidAnswer" | "noAnswers" | "noAnswersTitle" | "noAnswersIntro",
  string
> & Record<"limit" | "withoutPrograms" | "score" | "matchingPrograms", Count> & {
  coverage: (known: number, answered: number) => string;
  pointsOf: (points: string, max: string) => string;
  bestProgram: (name: string) => string;
  oneProgram: (name: string) => string;
  filtered: Record<string, (removed: number, only: number) => string>;
  gradesLabel: Record<string, string>;
  notices: Record<string, string>;
  parts: Record<string, string>;
};

export function v2Copy(copy: { quiz: object }): V2Copy {
  const texts = (copy.quiz as { v2?: V2Copy }).v2;
  if (!texts) throw new Error("The dictionary has no quiz.v2 texts");
  return texts;
}

/** The message without a connection, for the same reason. */
export function connectionError(copy: { common: object }): string {
  const text = (copy.common as { connectionError?: string }).connectionError;
  if (!text) throw new Error("The dictionary has no common.connectionError");
  return text;
}

/** Every value that the backend can send for these keys (docs/decisions/0017-quiz-v2-questions-and-scoring.md). */
export const FILTERS = ["degree", "fields", "languages", "over_budget", "other_country", "entrance_exam", "no_dorm"];
export const NOTICES = [
  "degree_unknown", "language_level_unknown", "language_unknown", "cost_unknown", "country_unknown",
  "entrance_exam_unknown", "dorm_unknown", "assumed_eu_fee",
];
export const GRADES = ["meets", "slightly_below", "below", "unknown"];
export const PARTS = [
  "field", "courses", "subjects", "activities", "combine_fields", "theory_practice", "teaching_formats", "class_size",
  "career_goal", "work_preferences", "work_abroad", "cost", "support", "country", "city", "grades",
];
