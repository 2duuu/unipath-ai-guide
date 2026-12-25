/**
 * Synthetic data for the program comparison and its exports, in the shapes of
 * docs/contracts.md ("Program comparison and exports"). Nothing here is a real university fact.
 */
import type { ComparisonExport, ComparisonProgram, ProgramMatch } from "@/types/quiz";
import romanian from "./romanian.json"; // src/i18n/english.test.ts allows no Romanian text in source files

export type Language = "en" | "ro";
export const LANGUAGES: Language[] = ["en", "ro"];

type Component = ComparisonProgram["components"][number];
type Fact = ComparisonProgram["facts"][keyof ComparisonProgram["facts"]];

/** Component IDs, maximum points and names, in contract order. */
export const COMPONENTS = [
  { id: "field", max: 25, en: "Fields of interest", ro: romanian.components.field },
  { id: "academic", max: 18, en: "Grades", ro: romanian.components.academic },
  { id: "courses", max: 16, en: "Course interest", ro: romanian.components.courses },
  { id: "study_preferences", max: 15, en: "Study preferences", ro: romanian.components.study_preferences },
  { id: "budget", max: 6, en: "Budget", ro: romanian.components.budget },
  { id: "learning_style", max: 6, en: "Learning style", ro: romanian.components.learning_style },
  { id: "interdisciplinary", max: 5, en: "Interdisciplinary interests", ro: romanian.components.interdisciplinary },
  { id: "international", max: 5, en: "International plans", ro: romanian.components.international },
  { id: "location", max: 4, en: "Location", ro: romanian.components.location },
];

export const FACTS = [
  "city", "degree_level", "duration_years", "teaching_language", "tuition_annual_eur",
  "accommodation_monthly_eur", "faculty", "ownership", "university_type", "theory_practice_balance",
] as const;

export const TEXT = {
  en: { unknown: "Unknown", notVerified: "Not verified", notScored: "Not scored", none: "None" },
  ro: romanian.text,
};

/** Strong and weak point texts. {label} is a field or study style, whose names are not in the contract. */
export const POINTS: Record<Language, Record<string, string>> = {
  en: {
    field_interest: "Matches your interest in {label}",
    course_interest: "You are very interested in {n} of its courses",
    course_low_interest: "You showed little interest in its courses",
    study_preferences: "Matches most of your study and career preferences",
    study_style: "Matches your preference for {label}",
    study_style_mismatch: "May not match how you like to study",
    interdisciplinary: "Matches your interdisciplinary interests",
    interdisciplinary_mismatch: "Little link to your interdisciplinary interests",
    international: "Matches your international plans",
    international_mismatch: "May not match your international plans",
    location: "Matches your preferred region",
    location_mismatch: "Outside your preferred region",
  },
  ro: romanian.points,
};

/** The whole text of a point. In Romanian the label must not be the raw English ID. */
export const pointPattern = (code: string, language: Language, count?: number) =>
  new RegExp(`^${POINTS[language][code]
    .replace("{n}", String(count))
    .replace("{label}", language === "ro" ? "(?!(business|practical|theoretical)$)\\S.*" : "\\S.*")}$`);

type Point = { code: string; params: Record<string, string | number> };
const point = (code: string, params: Point["params"] = {}): Point => ({ code, params });

interface Options {
  points: number[];
  /** Status and note for components that are not simply "scored" without a note. */
  marks?: Record<string, [Component["status"], Component["note"]]>;
  strengths?: Point[];
  weaknesses?: Point[];
  facts?: Record<string, string | number>;
  url?: string | null;
}

const CAREFUL: Options["marks"] = {
  academic: ["scored", "unverified_figure"],
  study_preferences: ["scored", "partly_estimated"],
  budget: ["scored", "unverified_figure"],
};

const fact = (value: string | number | null): Fact =>
  ({ value, status: value === null ? "unknown" : "not_verified", source_url: null, retrieved_at: null, academic_year: null }) as Fact;

function program(rank: number, id: number, name: string, university: string, options: Options): ComparisonProgram {
  const marks = { ...CAREFUL, ...options.marks };
  return {
    rank,
    program_id: id,
    program_name: name,
    university_id: id + 500,
    university_name: university,
    field: "stem",
    match_score: Math.round(options.points.reduce((sum, value) => sum + value, 0) * 10) / 10,
    components: COMPONENTS.map(({ id: component, max }, index) => {
      const [status, note] = marks[component] ?? ["scored", null];
      return { id: component, points: options.points[index], max_points: max, status, note };
    }),
    strengths: options.strengths ?? [],
    weaknesses: options.weaknesses ?? [],
    facts: Object.fromEntries(FACTS.map((key) => [key, fact(options.facts?.[key] ?? null)])),
    official_url: options.url === undefined ? `https://example.org/${id}` : options.url,
  } as ComparisonProgram;
}

const BACHELOR = {
  city: "Testville", degree_level: "bachelor", duration_years: 3, teaching_language: "English",
  ownership: "public", theory_practice_balance: "mostly_theory",
};
const LONG_NAME = `Synthetic ${"Interdisciplinary Engineering and Applied Sciences, ".repeat(5)}Extended Track`;

/** Twelve matched programs by rank. Between them they use every strong and weak point and every note. */
export const PROGRAMS: ComparisonProgram[] = [
  program(1, 31, "Applied Robotics", "Example University North", {
    points: [25, 14.2, 13.6, 12, 6, 6, 5, 4.2, 4], // 90.0
    strengths: [
      point("field_interest", { field: "stem" }), point("course_interest", { count: 3 }), point("study_preferences"),
      point("study_style", { style: "practical" }), point("interdisciplinary"), point("international"),
      point("location", { location: "romania" }),
    ],
    facts: BACHELOR,
  }),
  program(2, 7, romanian.program.name, romanian.program.university, {
    points: [25, 16.6, 15, 14, 6, 3, 2.5, 3.5, 4], // 89.6
    marks: { learning_style: ["neutral", "no_data"], interdisciplinary: ["neutral", "no_answer"] },
    strengths: [
      point("field_interest", { field: "business" }), point("course_interest", { count: 2 }),
      point("study_preferences"), point("location", { location: "romania" }),
    ],
    facts: { ...BACHELOR, city: romanian.program.city, degree_level: "master", duration_years: 2, teaching_language: "Romanian", ownership: "private" },
    url: null,
  }),
  // A name that a spreadsheet could take for a formula and a browser for markup, and no known fact.
  program(3, 19, "=1+1 Economics & <b>Law</b>", "Example University South", {
    points: [25, 15.9, 14, 13, 0, 6, 4, 3, 4], // 84.9
    marks: { budget: ["not_scored", "no_budget_limit"] },
    strengths: [
      point("field_interest", { field: "stem" }), point("course_interest", { count: 4 }), point("study_preferences"),
      point("study_style", { style: "theoretical" }), point("location", { location: "romania" }),
    ],
  }),
  program(4, 4, "Marine Studies", "Example Institute West", {
    points: [25, 17, 15.2, 14, 6, 0, 1, 4, 0], // 82.2
    strengths: [point("field_interest", { field: "stem" }), point("course_interest", { count: 5 }), point("study_preferences")],
    weaknesses: [point("study_style_mismatch"), point("interdisciplinary_mismatch"), point("location_mismatch")],
    facts: BACHELOR,
  }),
  program(5, 26, "Urban Geography", "Example Institute East", {
    points: [10, 16, 4.2, 9, 6, 0, 1, 1.5, 0], // 47.7
    weaknesses: [
      point("course_low_interest"), point("study_style_mismatch"), point("interdisciplinary_mismatch"),
      point("international_mismatch"), point("location_mismatch"),
    ],
    facts: { city: "Testville" },
  }),
  ...Array.from({ length: 7 }, (_, index) =>
    program(6 + index, 90 - index, index === 6 ? LONG_NAME : `Synthetic Program ${String.fromCharCode(65 + index)}`,
      index === 6 ? `${LONG_NAME} University` : `Example Academy ${index + 1}`, {
        points: [14 - index, 0, 8, 7.5, 3.2, 3, 2.5, 2.5, 2], // 42.7 and down
        marks: {
          field: ["neutral", "no_answer"], academic: ["not_scored", "no_answer"], courses: ["neutral", "no_data"],
          study_preferences: ["neutral", "no_answer"], learning_style: ["neutral", "no_answer"],
          interdisciplinary: ["neutral", "no_answer"], international: ["neutral", "no_data"], location: ["neutral", "no_answer"],
        },
        facts: BACHELOR,
      })),
];

/** The same program at the university of another one. */
export const at = (home: ComparisonProgram, entry: ComparisonProgram): ComparisonProgram =>
  ({ ...entry, university_id: home.university_id, university_name: home.university_name });
const [first, second, third, fourth, fifth, sixth] = PROGRAMS;
/** By rank, as the server sends them. Ranks 1, 3 and 6 share a university, and so do 2 and 5. */
export const MIXED = [first, second, at(first, third), fourth, at(second, fifth), at(first, sixth)];
/** MIXED as the files list it: universities by their best rank, then programs by rank. */
export const BY_UNIVERSITY = [MIXED[0], MIXED[2], MIXED[5], MIXED[1], MIXED[4], MIXED[3]];

/** The five programs shown on the results page, out of TOTAL matched. */
export const SHOWN = PROGRAMS.slice(0, 5);
export const TOTAL = 21;
export const SNAPSHOT = "synthetic.snapshot.token";

export const exportOf = (format: "pdf" | "xlsx", programs: ComparisonProgram[] = PROGRAMS): ComparisonExport =>
  ({ schema_version: "1", scoring_version: "full-quiz-3", format, total: programs.length, programs }) as ComparisonExport;

/** The same program as an entry of `matches`. */
export const matchOf = (entry: ComparisonProgram): ProgramMatch => ({
  program_id: entry.program_id,
  program_name: entry.program_name,
  university_name: entry.university_name,
  university_location: "Testville",
  degree_level: "bachelor",
  duration_years: entry.facts.duration_years.value as number, // null when unknown, like language and tuition
  language: entry.facts.teaching_language.value as string,
  tuition_annual: null as unknown as number,
  match_score: entry.match_score,
  match_type: "target",
  reasoning: `Synthetic reasoning ${entry.program_id}`,
  strength_rating: 7,
  field: entry.field,
});

/** Response of POST /api/submit/extended, for a student whose package has the full comparison. A free one's: freeComparison.ts */
export const fullQuizResponse = (programs = SHOWN, total = TOTAL, snapshot = SNAPSHOT) => ({
  profile_id: 1,
  match_type: "program",
  matches: programs.map(matchOf),
  comparison: { access: "full", schema_version: "1", scoring_version: "full-quiz-3", total, programs },
  snapshot,
});

/** Number of facts with the given status. */
export const countFacts = (entry: ComparisonProgram, status: "unknown" | "not_verified") =>
  FACTS.filter((key) => entry.facts[key].status === status).length;

/** Raw IDs such as "no_answer" or "mostly_theory", which must never be shown. */
export const RAW_ID = /[a-z]_[a-z]/;

// --- Universities ---

const universityFact = (value: string | number | null) =>
  ({ value, status: value === null ? "unknown" : "not_verified", source_url: null, retrieved_at: null, academic_year: null });

/** An entry of GET /api/universities. The figures outside `comparison` must never reach the comparison. */
const university = (id: number, name: string, values: { ownership?: string; students?: number; founded?: number; url?: string } = {}) => ({
  id, name, name_en: name, city: "Testville", country: "Romania", description: "Synthetic", description_translations: { en: "Synthetic" },
  tuition_annual_eur: 4321, tuition_annual_ron: null, acceptance_rate: 0.37, student_count: values.students ?? null, type: "public",
  programs_count: 1, program_fields: ["stem"], programs: [{ id: 1000 + id, name: `Synthetic program ${id}` }], website: "", national_rank: 17,
  comparison: {
    facts: {
      city: universityFact(values.ownership ? "Testville" : null),
      ownership: universityFact(values.ownership ?? null),
      student_count: universityFact(values.students ?? null),
      founded_year: universityFact(values.founded ?? null),
      teaching_languages: universityFact(null),
      tuition_annual_eur: universityFact(null),
    },
    official_url: values.url ?? null,
  },
});
export type University = ReturnType<typeof university>;

/** By name, with S and its variant with a comma before T. */
export const UNIVERSITIES = [
  // The universities of the first two programs, by ID.
  university(first.university_id, first.university_name, { ownership: "public", students: 12345, founded: 1860, url: "https://example.org/north" }),
  university(601, romanian.university, { ownership: "private", students: 900 }),
  university(602, "Tei Example Institute", { ownership: "public" }),
  university(second.university_id, second.university_name, { ownership: "public" }),
  university(603, "Zeta Example"), // no known fact
];

export const UNIVERSITY_FACTS = {
  en: {
    city: "City", ownership: "Public or private", student_count: "Students", founded_year: "Founded",
    teaching_languages: "Teaching languages", tuition_annual_eur: "Tuition per year (EUR)",
  },
  ro: romanian.universityFacts,
};
export const OWNERSHIP = { en: { public: "Public", private: "Private" }, ro: romanian.ownership };
