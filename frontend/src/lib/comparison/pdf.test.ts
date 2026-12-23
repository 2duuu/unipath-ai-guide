/** The real PDF file, read back with pdf.js. Contract: docs/contracts.md, "PDF file". */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "@/i18n";
import {
  BY_UNIVERSITY, COMPONENTS, LANGUAGES, MIXED, PROGRAMS, RAW_ID, TEXT, countFacts, exportOf, type Language,
} from "@/test/comparisonFixtures";
import { count, pdfText, pdfWords, readPdf, squash, type PdfPage } from "@/test/readFiles";
import type { ComparisonProgram } from "@/types/quiz";

const POINT_TEXT = {
  en: ["Matches most of your study and career preferences", "Matches your interest in", "Outside your preferred region"],
  ro: ["Se potrivește cu majoritatea preferințelor tale de studiu și carieră", "Se potrivește cu interesul tău pentru", "În afara regiunii preferate"],
};
const OF = { en: "of", ro: "din" };
const NO_CHANCE = { en: "not an admission chance", ro: "nu este o șansă de admitere" };

beforeEach(() => {
  // Vitest serves no assets, so read a font requested by URL from the project instead.
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    const name = decodeURIComponent(pathname);
    return new Response(fs.readFileSync(name.startsWith("/@fs/") ? name.slice(4) : path.join(process.cwd(), name)));
  });
});
afterEach(() => vi.unstubAllGlobals());

async function create(language: Language, programs: ComparisonProgram[], total = 21): Promise<PdfPage[]> {
  setLanguage(language);
  const { createPdfBlob } = await import("./pdf");
  const blob = await createPdfBlob({ ...exportOf("pdf", programs), total });
  return readPdf(new Uint8Array(await blob.arrayBuffer()));
}

/** Points as in "20.0 / 25"; Romanian may use a decimal comma. */
const score = (points: number, max: number, language: Language) => {
  const [whole, tenths] = points.toFixed(1).split(".");
  return new RegExp(`(?<![\\d.,])${whole}${language === "en" ? "\\." : "[.,]"}${tenths}\\s*/\\s*${max}(?!\\d)`);
};

describe.each(LANGUAGES)("PDF file in %s", (language) => {
  const { unknown, notVerified, notScored } = TEXT[language];

  it("orders programs by university, each named once on the first page, and keeps the overall rank", async () => {
    const [first, ...details] = await create(language, MIXED);
    const increasing = (positions: number[]) => {
      expect(positions).not.toContain(-1);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    };

    const overview = pdfText([first]);
    const universities = [...new Set(BY_UNIVERSITY.map(({ university_name }) => university_name))];
    for (const name of universities) expect(count(overview, squash(name)), name).toBe(1);
    const entries = universities.flatMap((name) =>
      [name, ...BY_UNIVERSITY.filter(({ university_name }) => university_name === name).map(({ program_name }) => program_name)]);
    increasing(entries.map((name) => overview.indexOf(squash(name))));

    const text = pdfText(details);
    const starts = BY_UNIVERSITY.map(({ program_name }) => text.indexOf(squash(program_name)));
    increasing(starts);
    BY_UNIVERSITY.forEach(({ university_name, rank }, index) => {
      const own = text.slice(starts[index], starts[index + 1]);
      expect(own).toMatch(new RegExp(`(?<!\\d)${rank}${OF[language]}21(?!\\d)`));
      expect(own).toContain(squash(university_name));
    });
  });

  // Each has its own university, so the order is the rank.
  it("shows the chosen programs, from several universities, and no others", async () => {
    const chosen = [PROGRAMS[0], PROGRAMS[1], PROGRAMS[3], PROGRAMS[4]];
    const text = pdfText(await create(language, chosen));

    const positions = chosen.map(({ program_name }) => text.indexOf(squash(program_name)));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const { university_name, rank } of chosen) {
      expect(text).toContain(squash(university_name));
      expect(text).toContain(squash(`${rank} ${OF[language]} 21`));
    }
    expect(text).not.toContain(squash(PROGRAMS[2].program_name));
    expect(text).not.toContain(squash(PROGRAMS[2].university_name));
  });

  it.each([0, 1, 2])("shows the index, all score parts, facts and website of program %i", async (index) => {
    const program = PROGRAMS[index];
    const pages = await create(language, [program]);
    const text = pdfText(pages);
    const words = pdfWords(pages);

    expect(words).toMatch(new RegExp(`(?<![\\d.,])${Math.round(program.match_score)}(?![.,]?\\d)`));
    program.components.forEach(({ status, points, max_points }, position) => {
      expect(text).toContain(squash(COMPONENTS[position][language]));
      if (status !== "not_scored") expect(words).toMatch(score(points, max_points, language));
    });
    expect(count(text, squash(notScored))).toBeGreaterThanOrEqual(program.components.filter(({ status }) => status === "not_scored").length);

    const missing = countFacts(program, "unknown") + (program.official_url ? 0 : 1);
    // Every unknown value, and the statement that unknown values are unknown.
    expect(count(text.toLowerCase(), unknown.toLowerCase())).toBeGreaterThan(missing);
    expect(count(text, squash(notVerified))).toBeGreaterThanOrEqual(countFacts(program, "not_verified"));
    if (program.facts.city.value) expect(text).toContain(squash(String(program.facts.city.value)));
    if (program.official_url) expect(text).toContain(program.official_url);
    expect(words).not.toMatch(RAW_ID);
    expect(words).not.toMatch(/€\s?0|\b(undefined|null|NaN)\b/);
  });

  it("shows strong and weak points and says that the index is not an admission chance", async () => {
    const text = pdfText(await create(language, [PROGRAMS[3]]));

    for (const point of POINT_TEXT[language]) expect(text).toContain(squash(point));
    expect(text.toLowerCase()).toContain(squash(NO_CHANCE[language]));
  });

  it("never leaves a university's name at the bottom of a page without a program", async () => {
    // As long as the longest name in the catalog, which takes two lines.
    const long = { ...PROGRAMS[3], university_id: 9000, university_name: `Zeta ${"Synthetic Sciences and ".repeat(4)}`.trim() };
    // Different numbers of short entries before it move it over the page break.
    for (let before = 0; before < 18; before++) {
      const programs = [
        ...Array.from({ length: before }, (_, index) => ({ ...PROGRAMS[0], rank: index + 1, program_id: 2000 + index, program_name: `Short ${index}` })),
        { ...long, rank: before + 1 },
      ];
      const pages = await create(language, programs, 24);
      const text = pdfText([pages.find((page) => pdfText([page]).includes(squash(long.university_name)))!]);
      const rest = text.slice(text.indexOf(squash(long.university_name)));
      expect(rest, `${before} programs before it`).toContain(squash(long.program_name));
    }
  }, 60_000);

  it("uses as many pages as needed and keeps all text on them", async () => {
    const programs = [...PROGRAMS, ...PROGRAMS.map((p) => ({ ...p, rank: p.rank + 12, program_id: p.program_id + 1000 }))];
    const pages = await create(language, programs, 24);

    expect(pages.length).toBeGreaterThan(1);
    for (const { width, height, items } of pages) {
      expect(items.length).toBeGreaterThan(0);
      for (const { text, x, y, width: length } of items) {
        const inside = x >= 0 && x + length <= width && y >= 0 && y <= height;
        expect(inside, `"${text}" at ${x}, ${y}, ${length} wide`).toBe(true);
      }
    }
    const text = pdfText(pages);
    for (const { program_name, university_name, rank } of programs) {
      expect(count(text, squash(program_name))).toBeGreaterThanOrEqual(2); // both copies, the long names included
      expect(count(text, squash(university_name))).toBeGreaterThanOrEqual(2);
      expect(text).toContain(squash(`${rank} ${OF[language]} 24`));
    }
    const parts = programs.flatMap(({ components }) => components).filter(({ status }) => status !== "not_scored");
    expect((pdfWords(pages).match(/\d[.,]\d\s*\/\s*\d/g) ?? []).length).toBeGreaterThanOrEqual(parts.length);
  }, 20_000);
});
