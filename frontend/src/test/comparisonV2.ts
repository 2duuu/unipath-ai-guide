/**
 * Synthetic comparison data with `schema_version` "2" (docs/decisions/0019-quiz-v2-comparison.md and 0037). It is made
 * from version 2's results as the backend does it, so the two always agree. Nothing here is a real university fact.
 *
 * The strings that the contract fixes are in comparisonV2Text.json, because source files hold no Romanian text.
 */
import type { ComparisonExport } from "@/types/quiz";
import { UNIVERSITIES, type Language, type University } from "./comparisonFixtures";
import data from "./quizV2.json";
import type { Part, V2Response, V2Result } from "./quizV2";
import { PARTS, type V2Copy } from "./quizV2Copy";
import text from "./comparisonV2Text.json";

export const TEXT_V2 = text;
export const SNAPSHOT_V2 = "synthetic.snapshot.version2";
/** In the order of the contract. */
export const FACTS_V2 = [
  "city", "degree_level", "duration_years", "teaching_language", "language_level", "tuition_annual_eur",
  "application_deadlines", "semester_fee_eur", "places", "bac_profiles", "extra_language", "living_costs_annual_eur", "entrance_exam", "state_funded", "scholarship", "dorm", "theory_practice", "class_size", "ownership",
] as const;
export type FactKey = (typeof FACTS_V2)[number];
/** The facts of docs/decisions/0037 are lists and objects; realFacts.ts has some. */
export type FactValue = string | number | boolean | object | null;
export interface FactV2 {
  value: FactValue;
  status: "verified" | "not_verified" | "sample" | "unknown";
  source_url: string | null;
  retrieved_at: string | null;
  academic_year: string | null;
}
export interface ProgramV2 {
  rank: number | null;
  program_id: number;
  program_name: string;
  university_id: number;
  university_name: string;
  field: string | null;
  match_score: number | null;
  coverage: { known: number; answered: number };
  components: Part[];
  grades: string | null;
  notices: string[];
  sample_data: boolean;
  facts: Record<FactKey, FactV2>;
  official_url: string | null;
}

/** Facts that a test gives to the programs of its results, by program ID. */
const GIVEN_FACTS = new WeakMap<V2Response, Record<number, Partial<Record<FactKey, FactV2>>>>();
/** The same results with these facts, with the deadlines also in the results themselves. */
export function withFacts(reply: V2Response, facts: Record<number, Partial<Record<FactKey, FactV2>>>): V2Response {
  for (const result of [...reply.matches, ...reply.unranked]) {
    Object.assign(result, { application_deadlines: facts[result.program_id]?.application_deadlines?.value ?? null });
  }
  GIVEN_FACTS.set(reply, facts);
  return reply;
}

const UNIVERSITY_IDS: Record<string, number> = {
  "Example Technical University": 1, "Example University of Engineering": 44, "Example Romanian University": 45, "Example Institute West": 46,
};
const known = (status: FactV2["status"]) => (value: FactValue): FactV2 =>
  ({ value, status, source_url: null, retrieved_at: null, academic_year: null });
const [catalog, sample] = [known("not_verified"), known("sample")];
const SOURCE = "https://example.org/admissions";
const verified = (value: FactValue): FactV2 =>
  ({ value, status: "verified", source_url: SOURCE, retrieved_at: "2026-01-15", academic_year: "2026-2027" });

/** Known facts by program ID; the others are unknown. */
const KNOWN_FACTS: Record<number, Partial<Record<FactKey, FactV2>>> = {
  22: {
    city: catalog("Testville"), degree_level: catalog("bachelor"), duration_years: catalog(4), teaching_language: catalog("English"),
    language_level: sample("B2"), tuition_annual_eur: sample(3500), living_costs_annual_eur: sample(6400), entrance_exam: sample(true),
    state_funded: sample(true), scholarship: sample(false), dorm: sample(true), theory_practice: catalog("mostly_theory"),
    class_size: sample("medium"), ownership: catalog("public"),
  },
  37: { // a fee of 0 is a value, and so is false
    city: catalog("Testville"), degree_level: catalog("bachelor"), duration_years: catalog(4), teaching_language: catalog("Romanian"),
    tuition_annual_eur: sample(0), living_costs_annual_eur: sample(4800), entrance_exam: sample(false), scholarship: sample(true),
    dorm: sample(true), class_size: sample("large"), ownership: catalog("public"),
  },
  2: {
    city: catalog("Testville"), degree_level: catalog("bachelor"), duration_years: catalog(4), teaching_language: catalog("English"),
    tuition_annual_eur: sample(1000), living_costs_annual_eur: sample(5100), scholarship: sample(true), dorm: sample(true),
    theory_practice: catalog("applied_science"), class_size: sample("medium"), ownership: catalog("public"),
  },
  61: {
    city: catalog("Testville"), degree_level: catalog("master"), duration_years: catalog(2), teaching_language: catalog("English"),
    language_level: verified("C1"), tuition_annual_eur: verified(0), living_costs_annual_eur: verified(7200), entrance_exam: verified(false),
    scholarship: verified(true), theory_practice: verified("industry_applications"), ownership: catalog("private"),
  },
  1: {
    city: catalog("Testville"), degree_level: catalog("bachelor"), duration_years: catalog(4), teaching_language: catalog("English"),
    theory_practice: catalog("mostly_theory"),
  },
  70: { state_funded: sample(true) },
};
const factsOf = (id: number) =>
  Object.fromEntries(FACTS_V2.map((key) => [key, KNOWN_FACTS[id]?.[key] ?? known("unknown")(null)])) as ProgramV2["facts"];

const isAsked = ({ status }: Part) => status !== "not_asked";
const scored = (parts: Part[]) => parts.filter(({ status }) => status === "scored");
const coverageOf = (parts: Part[]) => ({ known: scored(parts).length, answered: parts.filter(isAsked).length });
const sum = (numbers: number[]) => numbers.reduce((total, each) => total + each, 0);
const scoreOf = (parts: Part[]) => (100 * sum(scored(parts).map(({ points }) => points!))) / sum(scored(parts).map((part) => part.max_points));

const [template] = data.fullResults.matches;
/** A result whose parts have these points: null is unknown, and a missing one was not asked. */
function result(id: number, points: Record<string, number | null>, values: Partial<Record<keyof V2Result, unknown>>): V2Result {
  const components = (template.components as Part[]).map((part): Part => {
    const own = points[part.id];
    return { ...part, points: own ?? null, status: own === undefined ? "not_asked" : own === null ? "unknown" : "scored" };
  });
  return {
    ...template, program_id: id, components, coverage: coverageOf(components), grades: null, notices: [], sample_data: false,
    match_score: values.rank === null ? null : scoreOf(components), ...values,
  } as unknown as V2Result;
}

/**
 * Four of 14 ranked programs and both unranked ones: quizV2.json's results and
 * - 61: verified facts, points with decimals, nothing to say under "Good to know";
 * - 70: next to nothing known, without a field, at a university without a ranked program.
 */
export function fullResponseV2(): V2Response {
  const reply = { access: "full", ...structuredClone(data.fullResults) } as unknown as V2Response;
  reply.matches.push(result(61, {
    field: 15, subjects: null, activities: 6.3, theory_practice: 1.875, career_goal: 0, work_preferences: null, cost: 10, support: 2.4,
    country: 4, city: null,
  }, {
    rank: 4, program_name: "Synthetic Management", university_name: "Example University of Engineering", degree_level: "master", duration_years: 2,
    field: "business_economics",
  }));
  reply.unranked.push(result(70, Object.fromEntries(PARTS.map((id) => [id, id === "country" ? 4 : null])), {
    rank: null, program_name: "Unmapped Studies", university_name: "Example Institute West", degree_level: null, duration_years: null, language: null,
    field: null, grades: "unknown", notices: ["degree_unknown", "language_unknown", "dorm_unknown"], sample_data: true,
  }));
  reply.total = { ranked: 14, unranked: 2 };
  return withFacts(reply, {});
}

/** What the backend compares for these results, with the full comparison. A free student's: freeComparison.ts */
export function comparisonOf(reply: V2Response) {
  const programs = [...reply.matches, ...reply.unranked].map((each): ProgramV2 => {
    const { rank, program_id, program_name, university_name, field, match_score, coverage, components, grades, notices, sample_data } = each;
    return {
      rank, program_id, program_name, university_id: UNIVERSITY_IDS[university_name] ?? 900 + program_id, university_name, field, match_score, coverage,
      components, grades, notices, sample_data, facts: { ...factsOf(program_id), ...GIVEN_FACTS.get(reply)?.[program_id] }, official_url: program_id === 70 ? null : `https://example.org/${program_id}`,
    };
  });
  return {
    access: "full", schema_version: "2", scoring_version: "quiz-v2-1", total: reply.total.ranked, total_unranked: reply.total.unranked,
    in_file: { ranked: Math.min(reply.total.ranked, 100), unranked: reply.unranked.length }, programs,
  };
}
export type ComparisonV2 = ReturnType<typeof comparisonOf>;

/** In the order of the response: four ranked programs, then the two without a score. */
export const PROGRAMS_V2 = comparisonOf(fullResponseV2()).programs;
const [first, second, third, fourth, fifth, sixth] = PROGRAMS_V2;
/** The same as the files list them. The last one's university has no ranked program. */
export const BY_UNIVERSITY_V2 = [first, fourth, second, third, fifth, sixth];

/** The student answered nothing that counts, so nothing was asked and nothing is ranked. */
export function unansweredV2(): V2Response {
  const reply = fullResponseV2();
  reply.matches = [];
  reply.unranked = [80, 81].map((id) =>
    result(id, {}, { rank: null, program_name: `Synthetic Example ${id}`, university_name: "Example Technical University", degree_level: "bachelor" }));
  reply.total = { ranked: 0, unranked: 2 };
  reply.filtered = [];
  return reply;
}

/** The export response with these programs. */
export function exportV2(format: "pdf" | "xlsx", programs: ProgramV2[] = PROGRAMS_V2) {
  const ranked = programs.filter(({ rank }) => rank !== null).length;
  const unranked = programs.length - ranked;
  return {
    schema_version: "2", scoring_version: "quiz-v2-1", format, total: ranked, total_unranked: unranked, in_file: { ranked, unranked }, programs,
  } as unknown as ComparisonExport;
}

/** The same program when this part was not asked. */
export function withoutPart(program: ProgramV2, id: string): ProgramV2 {
  const components = program.components.map((part): Part => (part.id === id ? { ...part, points: null, status: "not_asked" } : part));
  return { ...program, components, coverage: coverageOf(components), match_score: program.rank === null ? null : scoreOf(components) };
}

/** The universities of PROGRAMS_V2, and one that is not in the results. */
export const UNIVERSITIES_V2: University[] = [...Object.entries(UNIVERSITY_IDS), ["Example Academy Elsewhere", 47] as const]
  .map(([name, id], index) => ({
    ...structuredClone(UNIVERSITIES[index]), id, name, name_en: name,
    programs: PROGRAMS_V2.filter(({ university_id }) => university_id === id).map(({ program_id, program_name }) => ({ id: program_id, name: program_name, application_deadlines: null })),
  }));

/** The parts in each list, by the rule of docs/decisions/0018-quiz-v2-pages.md. */
export function listsOf({ components }: ProgramV2) {
  const share = ({ points, max_points }: Part) => points! / max_points;
  const missing = ({ points, max_points }: Part) => max_points - points!;
  return {
    matches: scored(components).filter((part) => share(part) >= 0.7 - 1e-9).sort((a, b) => b.points! - a.points!).slice(0, 3).map(({ id }) => id),
    mismatches: scored(components).filter((part) => share(part) <= 0.4 + 1e-9).sort((a, b) => missing(b) - missing(a)).slice(0, 3).map(({ id }) => id),
    unknowns: components.filter(({ status }) => status === "unknown").map(({ id }) => id),
  };
}
export const LISTS = ["matches", "mismatches", "unknowns"] as const;
/** The sentences under "Good to know". */
export const goodToKnow = ({ grades, notices }: ProgramV2, texts: V2Copy) =>
  [...(grades ? [texts.gradesLabel[grades]] : []), ...notices.map((notice) => texts.notices[notice])];

/** A number with at most one decimal; Romanian may use a decimal comma. */
const decimal = (value: number, language: Language) => String(Math.round(value * 10) / 10).replace(".", language === "en" ? "\\." : "[.,]");
/** "5.6 / 8". White space does not matter, so that it also fits the text of a PDF. */
export const pointsPattern = ({ points, max_points }: Part, language: Language) =>
  new RegExp(`(?<![\\d.,])${decimal(points!, language)}\\s*/\\s*${decimal(max_points, language)}(?![\\d]|[.,]\\d)`);

/** How a known value is shown. Where the contract fixes no words, only the option's ID is ruled out. */
export function valuePattern(key: FactKey, value: FactValue, language: Language): RegExp {
  const { yes, no, locale } = text[language];
  const words: Record<string, Record<Language, RegExp>> = {
    bachelor: { en: /^Bachelor's$/, ro: /^Licen/ }, master: { en: /^Master's$/, ro: /^Master/ },
    English: { en: /^English$/, ro: /^Englez/ }, Romanian: { en: /^Romanian$/, ro: /^Rom.n/ },
    public: { en: /^Public$/, ro: /^Public/ }, private: { en: /^Private$/, ro: /^Privat/ },
  };
  if (typeof value === "boolean") return new RegExp(`^${value ? yes : no}$`);
  if (typeof value === "number") return new RegExp(`^${value.toLocaleString(locale).replace(".", "\\.")}$`);
  if (key === "theory_practice" || key === "class_size") return language === "en" ? /^\p{Lu}[\p{L} -]{2,}$/u : new RegExp(`^(?!${value}$)\\p{Lu}[\\p{L} -]{2,}$`, "iu");
  return words[value as string]?.[language] ?? new RegExp(`^${value}`);
}
/** Wording of version 1 for values that were filled in. */
export const MIDDLE_VALUE = /middle value|valo\S+ de mijloc/i;
/** A number 0 that stands alone. */
export const ZERO = /(?<![\d.,])0(?![\d]|[.,]\d)/;
export const RAW_CODE = /[a-z]_[a-z]|\bnull\b|undefined|NaN|\[object/;
