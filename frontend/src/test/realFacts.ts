/**
 * The facts of real programs in the forms of docs/decisions/0037-real-programs-in-the-catalog.md, for tests of the page, the PDF
 * and the Excel file. Every value is invented. The strings that the contract fixes are in realFactsText.json.
 */
import type { FactKey, FactV2, FactValue } from "./comparisonV2";
import text from "./realFactsText.json";

export const REAL_TEXT = text;
export interface Deadline {
  start: "september" | "february"; who: "eu_eea" | "other" | "everyone"; round: "early" | "regular";
  date?: string; month_day?: string; opens?: string; if?: "housing";
}
const EU: Deadline = { start: "september", who: "eu_eea", round: "regular" };
export const REGULAR: Deadline = { ...EU, date: "2027-05-01" };

/** One deadline of each form, by the name that its text has in realFactsText.json. */
export const DEADLINE_FORMS: Record<keyof typeof text.en.deadlines, Deadline> = {
  "with a year": REGULAR,
  "without a year": { ...EU, month_day: "05-01" },
  "a start in February": { ...EU, start: "february", month_day: "11-01" },
  "for housing": { ...EU, date: "2027-04-01", if: "housing" },
  "an early round": { ...EU, round: "early", date: "2027-01-15" },
  "an opening day": { ...EU, month_day: "07-15", opens: "05-15" },
};
export const FORM_NAMES = Object.keys(DEADLINE_FORMS) as (keyof typeof DEADLINE_FORMS)[];
export const EVERY_FORM = Object.values(DEADLINE_FORMS);
export const OPENING_WITH_YEAR: Deadline = { ...EU, date: "2027-07-15", opens: "2027-05-15" };

export const SOURCE_URL = "https://example.org/program";
export const verifiedFact = (value: FactValue): FactV2 =>
  ({ value, status: "verified", source_url: SOURCE_URL, retrieved_at: "2026-12-29", academic_year: "2027-2028" });
/** A value that we chose from words on the page (docs/decisions/0042). */
export const ourReading = (value: FactValue): FactV2 => ({ ...verifiedFact(value), status: "our_reading" });
export const UNKNOWN_FACT: FactV2 = { value: null, status: "unknown", source_url: null, retrieved_at: null, academic_year: null };
export const NEW_FACTS = ["application_deadlines", "semester_fee_eur", "places", "bac_profiles", "extra_language"] as const satisfies readonly FactKey[];

/**
 * Values of the facts whose words the contract leaves open. Two values of one fact mean different things, so their texts differ.
 * `says` must be in the text, `isSilent` must not.
 */
type Words = (typeof text)["en"];
export const OPEN_WORDS: { key: FactKey; value: object; says?: (words: Words) => RegExp; isSilent?: RegExp }[] = [
  { key: "semester_fee_eur", value: { amount: 365.1, includes_ticket: true }, says: ({ fee }) => new RegExp(fee) },
  { key: "semester_fee_eur", value: { amount: 365.1 }, says: ({ fee }) => new RegExp(fee) },
  { key: "semester_fee_eur", value: { amount: 0 }, says: () => /(?<!\d)0(?!\d)/ },
  { key: "places", value: { count: 512, selection: true }, says: () => /512/ },
  { key: "places", value: { count: 512 }, says: () => /512/ },
  { key: "places", value: {}, says: () => /\p{L}{3}/u, isSilent: /\d/ },
  { key: "bac_profiles", value: { accepted: ["real", "uman"], theoretical_only: true }, says: () => /real/i },
  { key: "bac_profiles", value: { accepted: ["real", "uman"] }, says: () => /real/i },
  { key: "bac_profiles", value: { accepted: ["real"] }, says: () => /real/i },
  { key: "extra_language", value: { language: "de", level: "A2" }, says: ({ german }) => new RegExp(`${german}.*A2`, "i") },
  { key: "extra_language", value: { language: "de" }, says: ({ german }) => new RegExp(german, "i"), isSilent: /A2|undefined|null/ },
];
/** Checks the texts of OPEN_WORDS, given in the same order. Returns what is wrong. */
export function wrongTexts(shown: string[], words: Words, unknown: string): string[] {
  return OPEN_WORDS.flatMap(({ key, value, says, isSilent }, index) => {
    const own = shown[index];
    const same = OPEN_WORDS.findIndex((other, position) => other.key === key && shown[position] === own);
    const isRaw = /[a-z]_[a-z]|\bnull\b|undefined|NaN|\[object|[{}]/.test(own);
    const isRight = own.trim() !== "" && own !== unknown && !isRaw && says!(words).test(own) && !isSilent?.test(own) && same === index;
    return isRight ? [] : [`${key} ${JSON.stringify(value)}: "${own}"`];
  });
}
