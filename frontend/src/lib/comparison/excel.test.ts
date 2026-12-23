/** The real .xlsx file, read back. Contract: docs/contracts.md, "Excel file". */
import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import {
  BY_UNIVERSITY, COMPONENTS, FACTS, LANGUAGES, MIXED, POINTS, PROGRAMS, RAW_ID, TEXT, exportOf, pointPattern,
} from "@/test/comparisonFixtures";
import { readXlsx, type Cell, type Sheet } from "@/test/readFiles";
import type { ComparisonExport } from "@/types/quiz";

const NAMES = {
  en: ["Programs", "Facts and sources", "About this file"],
  ro: ["Programe", "Date și surse", "Despre acest fișier"],
};
const COLUMNS = {
  en: [
    "Rank", "Program", "University", "Faculty", "City", "Degree", "Duration (years)", "Teaching language",
    "Tuition per year (EUR)", "Accommodation per month (EUR)", "University type (research or applied)",
    "Public or private", "Preference match index (0-100)", ...COMPONENTS.map(({ en, max }) => `${en} (max ${max})`),
    "Strong points", "Weak points", "Score parts to read with care", "University website",
  ],
  ro: [
    "Loc", "Program", "Universitate", "Facultate", "Oraș", "Nivel", "Durată (ani)", "Limba de predare",
    "Taxă pe an (EUR)", "Cazare pe lună (EUR)", "Tip universitate (cercetare sau aplicată)",
    "Publică sau privată", "Indice de potrivire (0-100)", ...COMPONENTS.map(({ ro, max }) => `${ro} (max ${max})`),
    "Puncte tari", "Puncte slabe", "Părți ale scorului de citit cu atenție", "Site-ul universității",
  ],
};
const SOURCE_COLUMNS = {
  en: ["Rank", "Program", "University", "Fact", "Value", "Status", "Academic year", "Retrieved on", "Source"],
  ro: ["Loc", "Program", "Universitate", "Informație", "Valoare", "Stare", "An universitar", "Data preluării", "Sursă"],
};
const TRANSLATED = {
  en: { bachelor: /bachelor/i, master: /master/i, English: /english/i, Romanian: /romanian/i, public: /^public$/i, private: /^private$/i },
  ro: { bachelor: /licen[țt]/i, master: /master/i, English: /englez/i, Romanian: /român/i, public: /^public/i, private: /^privat/i },
};

async function create(data: ComparisonExport): Promise<Sheet[]> {
  const { createExcelBlob } = await import("./excel");
  return readXlsx(new Uint8Array(await (await createExcelBlob(data)).arrayBuffer()));
}

describe.each(LANGUAGES)("Excel file in %s", (language) => {
  const text = TEXT[language];
  const columns = COLUMNS[language];
  let sheets: Sheet[];
  let rows: Cell[][];
  const cell = (row: number, column: number) => rows[row][column];
  const column = (english: string) => COLUMNS.en.indexOf(english);

  beforeEach(async () => {
    setLanguage(language);
    sheets = await create(exportOf("xlsx"));
    rows = sheets[0].rows.slice(1);
  });

  it("has the three sheets and the exact columns", () => {
    expect(sheets.map(({ name }) => name)).toEqual(NAMES[language]);
    expect(sheets[0].rows[0]).toEqual(columns);
    expect(sheets[1].rows[0]).toEqual(SOURCE_COLUMNS[language]);
  });

  it("orders programs and facts by university and keeps the overall rank", async () => {
    const identity = ({ rank, program_name, university_name }: (typeof MIXED)[number]) => [rank, program_name, university_name];
    const [programs, facts] = await create(exportOf("xlsx", MIXED));
    expect(programs.rows.slice(1).map((row) => row.slice(0, 3))).toEqual(BY_UNIVERSITY.map(identity));
    expect(facts.rows.slice(1).map((row) => row.slice(0, 3))).toEqual(BY_UNIVERSITY.flatMap((program) => FACTS.map(() => identity(program))));
  });

  // Every program of PROGRAMS has its own university, so the order is the rank.
  it("has one row per program, with numbers as numbers and no empty cell", () => {
    expect(rows.map((row) => row.slice(0, 3))).toEqual(PROGRAMS.map((p) => [p.rank, p.program_name, p.university_name]));
    PROGRAMS.forEach((program, index) => {
      expect(rows[index]).toHaveLength(columns.length);
      for (const value of rows[index]) expect(value === null || value === "").toBe(false);
      expect(cell(index, column("Preference match index (0-100)"))).toBe(Math.round(program.match_score));
    });
    expect(JSON.stringify(sheets)).not.toMatch(RAW_ID);
  });

  it("gives every score part its points, or says that it was not scored", () => {
    const first = column("Fields of interest (max 25)");
    PROGRAMS.forEach(({ components }, index) =>
      components.forEach(({ status, points }, offset) => {
        const value = cell(index, first + offset);
        if (status === "not_scored") expect(value).toBe(text.notScored);
        else {
          expect(typeof value).toBe("number");
          expect(value).toBeCloseTo(points, 1);
        }
      }),
    );
  });

  it("shows the facts, translated where they are words, and unknown ones as unknown", () => {
    const words = TRANSLATED[language] as Record<string, RegExp>;
    PROGRAMS.forEach(({ facts, official_url }, index) => {
      const known = (key: (typeof FACTS)[number], name: string) => {
        const { value } = facts[key];
        const shown = cell(index, column(name));
        if (value === null) expect(shown).toBe(text.unknown);
        else if (words[value]) expect(shown).toMatch(words[value]);
        else expect(shown).toBe(value);
      };
      known("city", "City");
      known("degree_level", "Degree");
      known("duration_years", "Duration (years)");
      known("teaching_language", "Teaching language");
      known("ownership", "Public or private");
      known("faculty", "Faculty");
      known("tuition_annual_eur", "Tuition per year (EUR)");
      known("accommodation_monthly_eur", "Accommodation per month (EUR)");
      known("university_type", "University type (research or applied)");
      expect(cell(index, column("University website"))).toBe(official_url ?? text.unknown);
    });
  });

  it("lists the strong and weak points of the data, in order", () => {
    const used = new Set<string>();
    PROGRAMS.forEach((program, index) => {
      for (const [name, points] of [["Strong points", program.strengths], ["Weak points", program.weaknesses]] as const) {
        const shown = String(cell(index, column(name)));
        if (points.length === 0) {
          expect(shown).toBe(text.none);
          continue;
        }
        const parts = shown.split("; ");
        expect(parts).toHaveLength(points.length);
        points.forEach(({ code, params }, position) => {
          used.add(code);
          expect(parts[position]).toMatch(pointPattern(code, language, (params as { count?: number }).count));
        });
      }
    });
    expect([...used].sort()).toEqual(Object.keys(POINTS.en).sort()); // the fixture covers every code
  });

  it("names every score part to read with care, with the reason", () => {
    PROGRAMS.forEach(({ components }, index) => {
      let rest = String(cell(index, column("Score parts to read with care")));
      const noted = components.filter(({ note }) => note);
      for (const { id } of noted) {
        const name = COMPONENTS.find((component) => component.id === id)![language];
        expect(rest).toContain(name);
        rest = rest.replace(name, "");
      }
      // More than the names: at least a few words for each.
      expect(rest.replace(/[^\p{L}]/gu, "").length).toBeGreaterThan(noted.length * 5);
    });
    // A part without a note is not listed.
    expect(cell(0, column("Score parts to read with care"))).not.toContain(COMPONENTS[0][language]);
  });

  it("says none when no score part needs care", async () => {
    const [program] = PROGRAMS;
    const components = program.components.map((component) => ({ ...component, status: "scored", note: null }) as typeof component);
    const [programs] = await create(exportOf("xlsx", [{ ...program, components }]));
    expect(programs.rows[1][column("Score parts to read with care")]).toBe(text.none);
  });

  it("lists every fact of every program with its status and source", () => {
    const facts = sheets[1].rows.slice(1);
    expect(facts).toHaveLength(PROGRAMS.length * FACTS.length);
    PROGRAMS.forEach((program, index) => {
      const own = facts.slice(index * FACTS.length, (index + 1) * FACTS.length);
      for (const row of own) {
        expect(row.slice(0, 3)).toEqual([program.rank, program.program_name, program.university_name]);
        expect(row.slice(6)).toEqual([text.unknown, text.unknown, text.unknown]); // nothing has a source yet
      }
      expect(new Set(own.map((row) => row[3])).size).toBe(FACTS.length);
      const statuses = own.map((row) => row[5]);
      const unknown = FACTS.filter((key) => program.facts[key].value === null).length;
      expect(statuses.filter((status) => status === text.unknown)).toHaveLength(unknown);
      expect(statuses.filter((status) => status === text.notVerified)).toHaveLength(FACTS.length - unknown);
      for (const row of own) expect(row[4] === text.unknown).toBe(row[5] === text.unknown);
    });
  });

  it("shows the source, date and academic year of a fact that has them", async () => {
    const [program] = PROGRAMS;
    const tuition = {
      value: 1234, status: "verified", source_url: "https://example.org/fees", retrieved_at: "2026-01-15", academic_year: "2026-2027",
    } as const;
    const [programs, facts] = await create(
      exportOf("xlsx", [{ ...program, facts: { ...program.facts, tuition_annual_eur: tuition } } as typeof program]),
    );

    expect(programs.rows[1][column("Tuition per year (EUR)")]).toBe(1234);
    const row = facts.rows.find((cells) => cells[4] === 1234)!;
    expect(row[6]).toBe("2026-2027");
    expect(String(row[7])).toContain("2026");
    expect(row[8]).toBe("https://example.org/fees");
    expect([text.unknown, text.notVerified]).not.toContain(row[5]);
  });

  it("explains the index and unknown values", () => {
    const about = sheets[2].rows.flat().join(" ");
    const [index, chance, zero, free] = {
      en: [/preference/i, /not an admission chance/i, /zero/i, /free/i],
      ro: [/preferin/i, /nu este o șansă de admitere/i, /zero/i, /gratuit/i],
    }[language];
    for (const pattern of [index, chance, zero, free]) expect(about).toMatch(pattern);
    expect(about.toLowerCase()).toContain(text.unknown.toLowerCase());
  });
});
