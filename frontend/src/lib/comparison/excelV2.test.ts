/** The real .xlsx file for version 2's results, read back. Contract: docs/decisions/0019-quiz-v2-comparison.md, "Files". */
import { beforeEach, describe, expect, it } from "vitest";
import { getCopy, setLanguage } from "@/i18n";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  BY_UNIVERSITY_V2, FACTS_V2, LISTS, MIDDLE_VALUE, PROGRAMS_V2, RAW_CODE, TEXT_V2, comparisonOf, exportV2, goodToKnow, listsOf,
  unansweredV2, valuePattern, withoutPart, type ProgramV2,
} from "@/test/comparisonV2";
import { PARTS, v2Copy } from "@/test/quizV2Copy";
import { readXlsx, type Cell, type Sheet } from "@/test/readFiles";

/** The first row has the logo and the title. */
const HEADER = 1;
const DATA = 2;
const [A, B, C, D, U1, U2] = PROGRAMS_V2;
/** Before the facts: rank, program, index, university and known criteria. */
const [RANK, PROGRAM, INDEX, UNIVERSITY, KNOWN, FIRST_FACT] = [0, 1, 2, 3, 4, 5];
const FIRST_PART = FIRST_FACT + FACTS_V2.length;

async function create(programs = PROGRAMS_V2, selected?: ProgramV2[]): Promise<Sheet[]> {
  const { createExcelBlob } = await import("./excel");
  const blob = await createExcelBlob(exportV2("xlsx", programs), selected?.map(({ program_id }) => program_id));
  return readXlsx(new Uint8Array(await blob.arrayBuffer()));
}
const isGold = (color: string | null) => {
  const [r, g, b] = (color ?? "#ffffff").slice(1).match(/../g)!.map((part) => parseInt(part, 16));
  return r >= g && g > b && r - b > 25;
};
const all = (sheets: Sheet[]) => sheets.flatMap(({ rows }) => rows.flat()).join("\n");

describe.each(LANGUAGES)("version 2's Excel file in %s", (language) => {
  const text = TEXT_V2[language];
  /** The lines of a cell, without the tag for invented values, which may be in any cell of the row. */
  const lines = (cell: Cell) => String(cell).split("\n").map((line) => line.replace(/^• /, "")).filter((line) => line !== text.sampleTag);
  let sheets: Sheet[];
  let rows: Cell[][];
  beforeEach(async () => {
    setLanguage(language);
    sheets = await create();
    rows = sheets[0].rows.slice(DATA);
  });
  const headers = (parts: string[]) => {
    const names: Record<string, string> = text.factNames;
    const { max_points } = { max_points: Object.fromEntries(A.components.map((part) => [part.id, part.max_points])) };
    return [
      ...text.columns, text.knownCriteria,
      // The contract fixes the names of the facts that version 1 has too.
      ...FACTS_V2.map((key) => names[key] ?? expect.stringMatching(/\p{L}{3}/u)),
      ...parts.map((id) => `${v2Copy(getCopy()).parts[id]} (max ${max_points[id]})`),
      text.matches, text.mismatches, text.unknowns, text.goodToKnow, text.website,
    ];
  };

  it("has the three sheets and the exact columns", () => {
    expect(sheets.map(({ name }) => name)).toEqual(text.sheets);
    expect(sheets[0].rows[HEADER]).toEqual(headers(PARTS));
    expect(new Set(sheets[0].rows[HEADER]).size).toBe(FIRST_PART + PARTS.length + 5); // no name twice
  });

  it("has no column for a part that was asked for no program", async () => {
    const [programs] = await create(PROGRAMS_V2.map((program) => withoutPart(program, "career_goal")));
    expect(programs.rows[HEADER]).toEqual(headers(PARTS.filter((id) => id !== "career_goal")));
  });

  it("orders programs by university, those without a score last, and says so instead of 0", () => {
    expect(rows).toHaveLength(BY_UNIVERSITY_V2.length);
    BY_UNIVERSITY_V2.forEach((program, position) => {
      const row = rows[position];
      expect(row).toHaveLength(sheets[0].rows[HEADER].length);
      expect(row.filter((cell) => cell === null || cell === "")).toEqual([]);
      expect(lines(row[PROGRAM])[0]).toBe(program.program_name);
      expect(row[UNIVERSITY]).toBe(program.university_name);
      expect(row[RANK]).toBe(program.rank ?? text.notRanked);
      expect(row[INDEX]).toBe(program.match_score === null ? text.noScore : Math.round(program.match_score));
      const { known, answered } = program.coverage;
      expect(row[KNOWN]).toBe(`${known} ${{ en: "of", ro: "din" }[language]} ${answered}`);
    });
  });

  it("has no known criteria when the student answered nothing that counts", async () => {
    const programs = comparisonOf(unansweredV2()).programs;
    const [{ rows: cells }] = await create(programs);
    expect(cells.slice(DATA).map((row) => [row[INDEX], row[KNOWN]])).toEqual(programs.map(() => [text.noScore, text.none]));
  });

  it("gives every part its points as a number, and a missing one as text", () => {
    BY_UNIVERSITY_V2.forEach(({ program_name, components }, position) => components.forEach(({ id, status, points }, offset) => {
      const cell = rows[position][FIRST_PART + offset];
      if (status === "scored") {
        expect(typeof cell, `${program_name}, ${id}`).toBe("number");
        expect(cell).toBeCloseTo(points!, 1);
      } else expect(cell, `${program_name}, ${id}`).toBe(status === "unknown" ? text.unknown : text.notAsked);
    }));
  });

  it("shows the 19 facts: numbers as numbers, 0 too, and yes and no as words", () => {
    BY_UNIVERSITY_V2.forEach(({ program_name, facts, official_url }, position) => {
      FACTS_V2.forEach((key, offset) => {
        const cell = rows[position][FIRST_FACT + offset];
        const { value } = facts[key];
        if (value === null) expect(cell, `${program_name}, ${key}`).toBe(text.unknown);
        else if (typeof value === "number") expect(cell, `${program_name}, ${key}`).toBe(value);
        else expect(cell, `${program_name}, ${key}`).toMatch(valuePattern(key, value, language));
      });
      expect(rows[position].at(-1)).toBe(official_url ?? text.unknown);
    });
  });

  it("lists what matches, what does not, what is unknown and what is good to know", () => {
    const texts = v2Copy(getCopy());
    const first = FIRST_PART + PARTS.length;
    BY_UNIVERSITY_V2.forEach((program, position) => {
      const row = rows[position];
      LISTS.forEach((list, offset) => {
        const names = listsOf(program)[list].map((id) => texts.parts[id]);
        expect(lines(row[first + offset]), `${program.program_name}, ${list}`).toEqual(names.length ? names : [text.none]);
      });
      const sentences = goodToKnow(program, texts);
      expect(lines(row[first + LISTS.length]), program.program_name).toEqual(sentences.length ? sentences : [text.none]);
    });
  });

  it("has one row per program and fact with its status, year, date and source", () => {
    const facts = sheets[1].rows.slice(DATA);
    expect(facts).toHaveLength(BY_UNIVERSITY_V2.length * FACTS_V2.length);
    const labels = sheets[0].rows[HEADER].slice(FIRST_FACT, FIRST_PART);
    BY_UNIVERSITY_V2.forEach((program, position) => FACTS_V2.forEach((key, offset) => {
      const where = `${program.program_name}, ${key}`;
      const row = facts[position * FACTS_V2.length + offset];
      const { value, status, source_url, retrieved_at, academic_year } = program.facts[key];
      expect(row.slice(0, 4), where).toEqual([program.rank ?? text.notRanked, program.program_name, program.university_name, labels[offset]]);
      expect(row[4], where).toEqual(rows[position][FIRST_FACT + offset]); // the same value as in the first sheet
      const statuses = { verified: text.verified, our_reading: text.ourReading, not_verified: text.notVerified, sample: text.invented, unknown: text.unknown };
      expect(row[5], where).toBe(statuses[status]);
      expect(row[6], where).toBe(academic_year ?? text.unknown);
      if (retrieved_at) expect(String(row[7]), where).toMatch(/15.*2026|2026.*15/);
      else expect(row[7], where).toBe(text.unknown);
      expect(row[8], where).toBe(source_url ?? text.unknown);
      if (value !== null) expect(row[4], where).not.toBe(text.unknown);
    }));
  });

  it("says that some values are invented, and marks each program that has them", async () => {
    expect(all([sheets[2]])).toContain(text.fileNotice);
    expect(all([sheets[2]])).toContain(text.tuitionNote);
    BY_UNIVERSITY_V2.forEach(({ program_name, sample_data }, position) =>
      expect(rows[position].join("\n").includes(text.sampleTag), program_name).toBe(sample_data));

    const without = await create([{ ...D, rank: 1 }, U1]);
    expect(without[0].rows[DATA][INDEX]).toBe(Math.round(D.match_score!));
    for (const own of [text.fileNotice, text.sampleTag, text.invented]) expect(all(without)).not.toContain(own);
  });

  it.each([
    { selection: "nothing", selected: [], best: A, line: text.bestInResults },
    { selection: "two ranked programs", selected: [D, B], best: B, line: text.bestCompared },
    { selection: "two ranked programs and one without a score", selected: [U2, D, C], best: C, line: text.bestCompared },
    { selection: "one ranked program and one without a score", selected: [D, U1], best: A, line: text.bestInResults },
    { selection: "two programs without a score", selected: [U1, U2], best: A, line: text.bestInResults },
  ])("marks only the best match when the student compares $selection", async ({ selected, best, line }) => {
    const [programs] = await create(PROGRAMS_V2, selected);
    BY_UNIVERSITY_V2.forEach((program, position) => {
      const [row, styles] = [programs.rows[DATA + position], programs.styles[DATA + position]];
      expect(String(row[PROGRAM]).includes(line), program.program_name).toBe(program === best);
      const gold = styles.flatMap(({ fill }, column) => (isGold(fill) ? [column] : []));
      expect(gold, program.program_name).toEqual(program === best ? [PROGRAM, INDEX, UNIVERSITY] : []);
    });
    expect(JSON.stringify(programs.rows).split("★")).toHaveLength(2);
  });

  it("marks nothing without a ranked program", async () => {
    const file = await create([U1, U2], [U1, U2]);
    const [programs] = file;
    expect(programs.rows.slice(DATA).map((row) => [row[RANK], lines(row[PROGRAM]), row[INDEX]]))
      .toEqual([U1, U2].map((program) => [text.notRanked, [program.program_name], text.noScore]));
    expect(JSON.stringify(programs.rows)).not.toContain("★");
    expect(programs.styles.slice(DATA).flat().filter(({ fill }) => isGold(fill))).toEqual([]);
    expect(all(file)).not.toMatch(RAW_CODE);
  });

  it("never shows codes, words of version 1's lists or middle values", () => {
    expect(all(sheets)).not.toMatch(RAW_CODE);
    expect(all(sheets)).not.toMatch(MIDDLE_VALUE);
    expect(sheets[0].rows[HEADER].filter((title) => text.oldTitles.includes(String(title)))).toEqual([]);
  });

  it("keeps the look of version 1: visible titles, and missing values in grey italics", () => {
    expect(sheets.map(({ frozen }) => frozen)).toEqual([{ rows: 2, columns: 3 }, { rows: 2, columns: 0 }, { rows: 2, columns: 0 }]);
    for (const { rows: cells, styles } of sheets.slice(0, 2)) {
      cells.slice(DATA).forEach((row, r) => row.forEach((value, c) => {
        if (value === text.unknown || value === text.none) expect(styles[DATA + r][c].italic, String(value)).toBe(true);
      }));
    }
  });
});
