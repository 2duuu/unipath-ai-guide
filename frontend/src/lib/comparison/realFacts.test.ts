/**
 * The facts of real programs in the real PDF and Excel files, read back.
 * Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "On the page, in the PDF and in the Excel file", and 0042.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { FACTS_V2, PROGRAMS_V2, RAW_CODE, TEXT_V2, exportV2, type FactKey, type FactV2, type ProgramV2 } from "@/test/comparisonV2";
import {
  DEADLINE_FORMS, EVERY_FORM, FORM_NAMES, NEW_FACTS, OPENING_WITH_YEAR, OPEN_WORDS, REAL_TEXT, REGULAR, SOURCE_URL, UNKNOWN_FACT,
  ourReading, verifiedFact, wrongTexts,
} from "@/test/realFacts";
import { count, pdfText, pdfWords, readPdf, readXlsx, squash, type Sheet } from "@/test/readFiles";

/** A program of the comparison with these facts instead of its own. */
const having = (facts: Partial<Record<FactKey, FactV2>>, index = 0): ProgramV2 => ({
  ...PROGRAMS_V2[0], program_id: 1000 + index, rank: index + 1, program_name: `Synthetic Program ${"ABCDEFGHIJKL"[index]}`,
  university_id: 1000 + index, university_name: `Example University ${"ABCDEFGHIJKL"[index]}`, sample_data: false,
  facts: { ...PROGRAMS_V2[4].facts, ...facts },
});
const withDeadlines = (...deadlines: object[]) => having({ application_deadlines: verifiedFact(deadlines) });

beforeEach(() => {
  // Vitest serves no assets, so read a font requested by URL from the project instead.
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    const name = decodeURIComponent(pathname);
    return new Response(fs.readFileSync(name.startsWith("/@fs/") ? name.slice(4) : path.join(process.cwd(), name)));
  });
});
afterEach(() => vi.unstubAllGlobals());

async function excel(language: Language, programs: ProgramV2[]): Promise<Sheet[]> {
  setLanguage(language);
  const { createExcelBlob } = await import("./excel");
  return readXlsx(new Uint8Array(await (await createExcelBlob(exportV2("xlsx", programs))).arrayBuffer()));
}
async function pdf(language: Language, programs: ProgramV2[]) {
  setLanguage(language);
  const { createPdfBlob } = await import("./pdf");
  return readPdf(new Uint8Array(await (await createPdfBlob(exportV2("pdf", programs))).arrayBuffer()));
}
/** After the title and the column names; five columns come before the facts. */
const [DATA, FIRST_FACT] = [2, 5];
const cell = ([programs]: Sheet[], key: FactKey, row = 0) => programs.rows[DATA + row][FIRST_FACT + FACTS_V2.indexOf(key)];
/** The value, status, academic year, date and source in the second sheet. */
const sourceRow = ([, facts]: Sheet[], key: FactKey) => facts.rows[DATA + FACTS_V2.indexOf(key)].slice(4, 9);
const everything = (sheets: Sheet[]) => sheets.flatMap(({ rows }) => rows.flat()).join("\n");

describe.each(LANGUAGES)("the facts of real programs in the files in %s", (language) => {
  const text = REAL_TEXT[language];
  const { unknown, verified, notVerified, ourReading: ours } = TEXT_V2[language];

  it("say each form of a deadline as agreed", async () => {
    for (const name of FORM_NAMES) {
      const program = withDeadlines(DEADLINE_FORMS[name]);
      expect(cell(await excel(language, [program]), "application_deadlines"), name).toBe(text.deadlines[name]);
      expect(pdfText(await pdf(language, [program])), name).toContain(squash(text.deadlines[name]));
    }
    const both = cell(await excel(language, [withDeadlines(OPENING_WITH_YEAR)]), "application_deadlines");
    expect(both).toMatch(new RegExp(text.openingWithYear));
  }, 30_000);

  it("list several deadlines one after the other, never as codes", async () => {
    const expected = FORM_NAMES.map((name) => text.deadlines[name]).join("; ");
    const sheets = await excel(language, [withDeadlines(...EVERY_FORM)]);
    expect(cell(sheets, "application_deadlines")).toBe(expected);
    expect(sourceRow(sheets, "application_deadlines")[0]).toBe(expected);
    expect(everything(sheets)).not.toMatch(RAW_CODE);
    const pages = await pdf(language, [withDeadlines(...EVERY_FORM)]);
    expect(pdfText(pages)).toContain(squash(expected));
    expect(pdfWords(pages)).not.toMatch(RAW_CODE);
  });

  it("have the source, the academic year and the day it was read", async () => {
    const sheets = await excel(language, [withDeadlines(REGULAR)]);
    const [, status, year, retrieved, source] = sourceRow(sheets, "application_deadlines");
    expect([status, year, source]).toEqual([verified, "2027-2028", SOURCE_URL]);
    expect(String(retrieved)).toMatch(/29.*2026|2026.*29/);
  });

  it("say that a value is our reading of the page, with its source like a verified one", async () => {
    const program = having({ theory_practice: ourReading("balanced"), dorm: verifiedFact(true) });
    const sheets = await excel(language, [program]);
    const [value, status, year, retrieved, source] = sourceRow(sheets, "theory_practice");
    expect([status, year, source]).toEqual([ours, "2027-2028", SOURCE_URL]);
    expect(value).toMatch(/\p{L}{3}/u);
    expect(String(retrieved)).toMatch(/29.*2026|2026.*29/);
    expect(sourceRow(sheets, "dorm")[1]).toBe(verified);

    const [read, checked] = [
      pdfText(await pdf(language, [program])), pdfText(await pdf(language, [having({ theory_practice: verifiedFact("balanced"), dorm: verifiedFact(true) })]))];
    expect(read).toContain(squash(ours));
    expect(checked).not.toContain(squash(ours));
    for (const words of [SOURCE_URL, "2027-2028", squash(notVerified)]) expect(count(read, words), words).toBe(count(checked, words));
  });

  it("ask to check the date only if a deadline is known", async () => {
    const [known, none] = [[withDeadlines(REGULAR)], [having({ tuition_annual_eur: verifiedFact(0) })]];
    expect(everything(await excel(language, known))).toContain(text.check);
    expect(pdfText(await pdf(language, known))).toContain(squash(text.check));
    expect(everything(await excel(language, none))).not.toContain(text.check);
    expect(pdfText(await pdf(language, none))).not.toContain(squash(text.check));
  });

  it("show 7 semesters as three and a half years", async () => {
    const program = having({ duration_years: verifiedFact(3.5) });
    expect(cell(await excel(language, [program]), "duration_years")).toBe(3.5);
    expect(pdfText(await pdf(language, [program]))).toMatch(new RegExp(`(?<!\\d)${text.halfYear.replace(".", "\\.")}(?!\\d)`));
  });

  it("say that an unknown tuition or fact is unknown, and that a tuition of 0 is 0", async () => {
    const sheets = await excel(language, [having({ tuition_annual_eur: verifiedFact(0) }), having({}, 1)]);
    expect([0, 1].map((row) => cell(sheets, "tuition_annual_eur", row))).toEqual([0, unknown]);
    for (const key of NEW_FACTS) expect(cell(sheets, key), key).toBe(unknown);
    // Every fact of the program is unknown.
    const facts = Object.fromEntries(FACTS_V2.map((key) => [key, UNKNOWN_FACT]));
    expect(count(pdfText(await pdf(language, [having(facts)])), squash(unknown))).toBeGreaterThanOrEqual(FACTS_V2.length);
  });

  it("say the fee, the places, the Bac profiles and another language in words", async () => {
    const programs = OPEN_WORDS.map(({ key, value }, index) => having({ [key]: verifiedFact(value) }, index));
    const sheets = await excel(language, programs);
    const shown = OPEN_WORDS.map(({ key }, row) => String(cell(sheets, key, row)));
    expect(wrongTexts(shown, text, unknown)).toEqual([]);
    const words = pdfText(await pdf(language, programs));
    for (const each of shown) expect(words, each).toContain(squash(each));
  }, 30_000);

  it.each([1, 2, 3])("keep every fact of %i programs apart and inside the pages of the PDF", async (n) => {
    const all = Object.fromEntries(OPEN_WORDS.map(({ key, value }) => [key, verifiedFact(value)]));
    const programs = Array.from({ length: n }, (_, index) => having({ ...all, application_deadlines: verifiedFact(EVERY_FORM) }, index));
    for (const [number, { items, width, height }] of (await pdf(language, programs)).entries()) {
      // The box around the letters: capitals above the baseline, tails and commas below it.
      const boxes = items.filter((item) => item.text.trim())
        .map((item) => ({ text: item.text, left: item.x, right: item.x + item.width, bottom: item.y - 0.2 * item.size, top: item.y + 0.75 * item.size }));
      boxes.forEach((box, index) => {
        const inside = box.left >= 0 && box.right <= width && box.bottom >= 0 && box.top <= height;
        expect(inside, `"${box.text}" inside page ${number + 1}`).toBe(true);
        const over = boxes.slice(index + 1).find((other) =>
          Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1
          && Math.min(box.top, other.top) - Math.max(box.bottom, other.bottom) > 1);
        expect(over && `"${over.text}" is over "${box.text}" on page ${number + 1}`).toBeUndefined();
      });
    }
  }, 30_000);

  it("can be made of results from before these facts", async () => {
    const old = having({});
    for (const key of NEW_FACTS) delete old.facts[key];
    const sheets = await excel(language, [old]);
    for (const key of NEW_FACTS) expect(cell(sheets, key), key).toBe(unknown);
    const pages = await pdf(language, [old]);
    expect(pdfText(pages)).toContain(squash(old.program_name));
    expect(pdfWords(pages)).not.toMatch(RAW_CODE);
  });
});
