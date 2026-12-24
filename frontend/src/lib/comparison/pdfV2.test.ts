/** The real PDF file for version 2's results, read back. Contract: docs/decisions/0019-quiz-v2-comparison.md, "Files". */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCopy, setLanguage } from "@/i18n";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  BY_UNIVERSITY_V2, FACTS_V2, LISTS, MIDDLE_VALUE, PROGRAMS_V2, RAW_CODE, TEXT_V2, ZERO, exportV2, goodToKnow, listsOf,
  pointsPattern, withoutPart, type ProgramV2,
} from "@/test/comparisonV2";
import { v2Copy } from "@/test/quizV2Copy";
import { count, pdfText, pdfWords, readPdf, squash, type PdfPage, type PdfText } from "@/test/readFiles";

const [A, , , D, U1, U2] = PROGRAMS_V2;
const OF = { en: "of", ro: "din" };

beforeEach(() => {
  // Vitest serves no assets, so read a font requested by URL from the project instead.
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    const name = decodeURIComponent(pathname);
    return new Response(fs.readFileSync(name.startsWith("/@fs/") ? name.slice(4) : path.join(process.cwd(), name)));
  });
});
afterEach(() => vi.unstubAllGlobals());

async function create(language: Language, programs: ProgramV2[]): Promise<PdfPage[]> {
  setLanguage(language);
  const { createPdfBlob } = await import("./pdf");
  return readPdf(new Uint8Array(await (await createPdfBlob(exportV2("pdf", programs))).arrayBuffer()));
}
/** The text of the pages after the first about each of these programs, in this order, without white space. */
function sections(pages: PdfPage[], programs: ProgramV2[]) {
  const text = pdfText(pages.slice(1));
  const starts = programs.map(({ program_name }) => text.indexOf(squash(program_name)));
  expect(starts, "the programs in this order").toEqual([...starts].sort((a, b) => a - b));
  expect(starts).not.toContain(-1);
  return starts.map((start, index) => text.slice(start, starts[index + 1]));
}
/** Without "0 to 100", which explains the index. */
const withoutScale = (words: string) => words.replace(/\b0 (to|la) 100\b/g, "");
const visible = ({ items }: PdfPage) => items.filter(({ text }) => text.trim());
/** The box around the letters: capitals above the baseline, tails and commas below it. */
const boxOf = ({ text, x, y, width, size }: PdfText) => ({ text, left: x, right: x + width, bottom: y - 0.2 * size, top: y + 0.75 * size });
/** As long as the longest names in the catalog. */
const long = (program: ProgramV2, index: number): ProgramV2 => ({
  ...program,
  program_id: 5000 + index,
  program_name: `${"Synthetic Materials Engineering and Sustainable Water Networks".slice(0, 61).trim().padEnd(62, "s")} ${String.fromCharCode(65 + index)}`,
  university_id: 7000 + index,
  university_name: `${"Example University of Sciences and Applied Technology Studies".slice(0, 61).trim().padEnd(62, "s")} ${String.fromCharCode(65 + index)}`,
});

describe.each(LANGUAGES)("version 2's PDF file in %s", (language) => {
  const text = TEXT_V2[language];
  const place = ({ rank }: ProgramV2) => (rank === null ? squash(text.notRanked) : `${rank}${OF[language]}4`);

  it("lists all programs by university on the first page, those without a score last and without a 0", async () => {
    const [first] = await create(language, PROGRAMS_V2);
    const page = pdfText([first]);
    const universities = [...new Set(BY_UNIVERSITY_V2.map(({ university_name }) => university_name))];
    const names = universities.flatMap((name) =>
      [name, ...BY_UNIVERSITY_V2.filter(({ university_name }) => university_name === name).map(({ program_name }) => program_name)]);
    const positions = names.map((name) => page.indexOf(squash(name)));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const name of names) expect(count(page, squash(name)), name).toBe(1);

    const words = pdfWords([first]);
    for (const { rank, match_score } of [A, D]) {
      expect(words).toMatch(new RegExp(`(?<![\\d.,])${Math.round(match_score!)}(?![.,]?\\d)`));
      expect(words).toMatch(new RegExp(`(?<!\\d)${rank}\\s*${OF[language]}\\s*4(?!\\d)`));
    }
    expect(count(page, squash(text.notRanked))).toBe(2);
    // The index is a dash or in words.
    expect(count(words, "–") + count(page, squash(text.noScore))).toBeGreaterThanOrEqual(2);
    expect(withoutScale(words)).not.toMatch(ZERO);
    expect(words).not.toMatch(RAW_CODE);
  });

  it("shows index, place, coverage and all parts of each program", async () => {
    const pages = await create(language, PROGRAMS_V2);
    const texts = v2Copy(getCopy());
    const own = sections(pages, BY_UNIVERSITY_V2);
    BY_UNIVERSITY_V2.forEach((program, index) => {
      const { program_name, university_name, match_score, coverage, components } = program;
      const shown = own[index];
      expect(shown, program_name).toContain(squash(university_name));
      expect(shown, program_name).toContain(place(program));
      expect(shown, program_name).toContain(squash(texts.coverage(coverage.known, coverage.answered)));
      if (match_score === null) expect(shown, program_name).toContain(squash(text.noScore));
      else expect(shown, program_name).toMatch(new RegExp(`(?<![\\d.,])${Math.round(match_score)}(?![.,]?\\d)`));
      for (const part of components) {
        expect(shown, program_name).toContain(squash(texts.parts[part.id]));
        if (part.status === "scored") expect(shown, `${program_name}, ${part.id}`).toMatch(pointsPattern(part, language));
      }
      // Nothing but the scored parts has points.
      const points = shown.match(/\d(?:[.,]\d)?\/\d/g) ?? [];
      expect(points, program_name).toHaveLength(components.filter(({ status }) => status === "scored").length);
      expect(count(shown, squash(text.notAsked)), program_name).toBe(components.filter(({ status }) => status === "not_asked").length);
      const unknown = components.filter(({ status }) => status === "unknown").length + FACTS_V2.filter((key) => program.facts[key].value === null).length;
      expect(count(shown, squash(text.unknown)), program_name).toBeGreaterThanOrEqual(unknown + (program.official_url ? 0 : 1));
    });
  });

  it("leaves out a part that was asked for no program", async () => {
    const programs = [A, D].map((program) => withoutPart(withoutPart(program, "career_goal"), "courses"));
    const pages = await create(language, programs);
    const { parts } = v2Copy(getCopy());
    const shown = pdfText(pages);
    expect(shown).not.toContain(squash(parts.career_goal));
    expect(shown).toContain(squash(parts.work_preferences));
  });

  it("has the three lists and \"Good to know\" of each program", async () => {
    const pages = await create(language, PROGRAMS_V2);
    const texts = v2Copy(getCopy());
    const own = sections(pages, BY_UNIVERSITY_V2);
    BY_UNIVERSITY_V2.forEach((program, index) => {
      const shown = own[index];
      const where = LISTS.map((list) => shown.indexOf(squash(text[list])));
      expect(where, `${program.program_name}: ${LISTS.map((list) => text[list])}`).not.toContain(-1);
      LISTS.forEach((list, position) => {
        const names = listsOf(program)[list].map((id) => texts.parts[id]);
        const after = shown.slice(where[position] + squash(text[list]).length);
        const start = names.length ? names[0] : text.none;
        expect(after.replace(/^[•:]/, "").startsWith(squash(start)), `${program.program_name}, ${list}: ${after.slice(0, 40)}`).toBe(true);
        for (const name of names) expect(after, list).toContain(squash(name));
      });
      const sentences = goodToKnow(program, texts);
      expect(shown.includes(squash(text.goodToKnow)), program.program_name).toBe(sentences.length > 0);
      for (const sentence of sentences) expect(shown, program.program_name).toContain(squash(sentence));
      for (const old of text.oldTitles) expect(shown).not.toContain(squash(old));
    });
  });

  it("has all 14 facts with their status, 0 and \"No\" as values, and the source of a verified one", async () => {
    const own = sections(await create(language, PROGRAMS_V2), BY_UNIVERSITY_V2);
    BY_UNIVERSITY_V2.forEach(({ program_name, facts, official_url }, index) => {
      const shown = own[index];
      const having = (status: string) => FACTS_V2.filter((key) => facts[key].status === status);
      for (const [status, label] of [["verified", text.verified], ["not_verified", text.notVerified], ["sample", text.invented]] as const) {
        expect(count(shown, squash(label)), `${program_name}: "${label}"`).toBe(having(status).length);
      }
      for (const key of FACTS_V2) {
        const { value } = facts[key];
        if (typeof value === "number") {
          const amount = value.toLocaleString(text.locale).replace(/[.]/g, "\\.");
          expect(shown, `${program_name}, ${key}`).toMatch(new RegExp(`(?<!\\d[.,]?)${amount}(?![.,]?\\d)`));
        } else if (typeof value === "boolean") expect(shown, `${program_name}, ${key}`).toContain(value ? text.yes : text.no);
      }
      expect(count(shown, "2026-2027"), program_name).toBeGreaterThanOrEqual(having("verified").length ? 1 : 0);
      if (having("verified").length) expect(shown.includes(squash(text.source)) || shown.includes(facts.tuition_annual_eur.source_url!)).toBe(true);
      if (official_url) expect(shown).toContain(official_url);
    });
  });

  it("says on the first page that some values are invented, and marks each program that has them", async () => {
    const pages = await create(language, PROGRAMS_V2);
    expect(pdfText([pages[0]])).toContain(squash(text.fileNotice));
    expect(pdfText([pages[0]])).toContain(squash(text.tuitionNote));
    const own = sections(pages, BY_UNIVERSITY_V2);
    BY_UNIVERSITY_V2.forEach(({ program_name, sample_data }, index) =>
      expect(own[index].includes(squash(text.sampleTag)), program_name).toBe(sample_data));

    const without = pdfText(await create(language, [{ ...D, rank: 1 }, U1]));
    expect(without).toContain(squash(text.noScore));
    for (const phrase of [text.fileNotice, text.sampleTag, text.invented]) expect(without).not.toContain(squash(phrase));
  });

  it("can be made of programs without a score alone", async () => {
    const pages = await create(language, [U1, U2]);
    const own = sections(pages, [U1, U2]);
    for (const shown of own) {
      expect(shown).toContain(squash(text.noScore));
      expect(shown).toContain(squash(text.notRanked));
    }
    const words = pdfWords(pages);
    expect(words).not.toMatch(RAW_CODE);
    expect(words).not.toMatch(new RegExp(`${OF[language]} 0\\b`));
    expect(withoutScale(words)).not.toMatch(ZERO);
  });

  it("never speaks of middle values", async () => {
    const words = pdfWords(await create(language, PROGRAMS_V2));
    expect(words).not.toMatch(MIDDLE_VALUE);
    expect(words).toContain(text.noScore); // the file does show version 2's results
  });

  it.each([1, 2, 3, 6, 12])("keeps the text of %i programs with long names apart and inside every page", async (n) => {
    const programs = Array.from({ length: n }, (_, index) => {
      // The last ones have no score.
      const program = index >= n - Math.floor(n / 3) ? [U1, U2][index % 2] : PROGRAMS_V2[index % 4];
      return long({ ...program, rank: program.rank === null ? null : index + 1 }, index);
    });
    const pages = await create(language, programs);
    const [first] = pages;
    for (const { program_name } of programs) expect(count(pdfText([first]), squash(program_name))).toBe(1);
    expect(pdfText(pages)).toContain(squash(text.matches));
    for (const [number, page] of pages.entries()) {
      const boxes = visible(page).map(boxOf);
      boxes.forEach((box, index) => {
        const inside = box.left >= 0 && box.right <= page.width && box.bottom >= 0 && box.top <= page.height;
        expect(inside, `"${box.text}" inside page ${number + 1}`).toBe(true);
        const over = boxes.slice(index + 1).find((other) =>
          Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1
          && Math.min(box.top, other.top) - Math.max(box.bottom, other.bottom) > 1);
        expect(over && `"${over.text}" is over "${box.text}" on page ${number + 1}`).toBeUndefined();
      });
    }
  }, 30_000);
});
