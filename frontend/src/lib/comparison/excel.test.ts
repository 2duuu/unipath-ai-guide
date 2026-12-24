/** The real .xlsx file, read back. Contract: docs/contracts.md, "Excel file". */
import { beforeEach, describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import {
  BY_UNIVERSITY, COMPONENTS, FACTS, LANGUAGES, MIXED, POINTS, PROGRAMS, RAW_ID, TEXT, exportOf, pointPattern,
} from "@/test/comparisonFixtures";
import { readXlsx, type Cell, type CellStyle, type Sheet } from "@/test/readFiles";
import romanian from "@/test/romanian.json";
import type { ComparisonExport } from "@/types/quiz";

/** The first row has the logo and the title. */
const HEADER = 1;
const DATA = 2;
const NAMES = {
  en: ["Programs", "Facts and sources", "About this file"],
  ro: ["Programe", "Date și surse", "Despre acest fișier"],
};
const COLUMNS = {
  en: [
    "Rank", "Program", "Preference match index (0-100)", "University", "Faculty", "City", "Degree", "Duration (years)", "Teaching language",
    "Tuition per year (EUR)", "Accommodation per month (EUR)", "University type (research or applied)",
    "Public or private", ...COMPONENTS.map(({ en, max }) => `${en} (max ${max})`),
    "Strong points", "Weak points", "Read with care", "University website",
  ],
  ro: [
    "Loc", "Program", "Indice de potrivire (0-100)", "Universitate", "Facultate", "Oraș", "Nivel", "Durată (ani)", "Limba de predare",
    "Taxă pe an (EUR)", "Cazare pe lună (EUR)", "Tip universitate (cercetare sau aplicată)",
    "Publică sau privată", ...COMPONENTS.map(({ ro, max }) => `${ro} (max ${max})`),
    "Puncte tari", "Puncte slabe", "De citit cu atenție", "Site-ul universității",
  ],
};
const SOURCE_COLUMNS = {
  en: ["Rank", "Program", "University", "Fact", "Value", "Status", "Academic year", "Retrieved on", "Source"],
  ro: ["Loc", "Program", "Universitate", "Informație", "Valoare", "Stare", "An universitar", "Data preluării", "Sursă"],
};
/** Why a score part needs care, in the order of the contract. */
const REASONS = {
  en: {
    no_answer: "Middle value, no answer from you", no_data: "Middle value, no data", no_budget_limit: "No budget limit set",
    unverified_figure: "Unverified figure", partly_estimated: "Partly estimated",
  },
  ro: {
    no_answer: "Valoare de mijloc, fără răspunsul tău", no_data: "Valoare de mijloc, fără date", no_budget_limit: "Fără limită de buget",
    unverified_figure: "Cifră neverificată", partly_estimated: "Estimat parțial",
  },
};
/** The second line of the best match's program cell. */
const BEST = {
  en: { compared: "★ Best match of the programs you compared", results: "★ Best match in your results" },
  ro: romanian.excel.best,
};
const TRANSLATED = {
  en: { bachelor: /bachelor/i, master: /master/i, English: /english/i, Romanian: /romanian/i, public: /^public$/i, private: /^private$/i },
  ro: { bachelor: /licen[țt]/i, master: /master/i, English: /englez/i, Romanian: /român/i, public: /^public/i, private: /^privat/i },
};

async function create(data: ComparisonExport, selected?: number[]): Promise<Sheet[]> {
  const { createExcelBlob } = await import("./excel");
  return readXlsx(new Uint8Array(await (await createExcelBlob(data, selected)).arrayBuffer()));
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
    rows = sheets[0].rows.slice(DATA);
  });

  it("has the three sheets and the exact columns", () => {
    expect(sheets.map(({ name }) => name)).toEqual(NAMES[language]);
    expect(sheets[0].rows[HEADER]).toEqual(columns);
    expect(sheets[1].rows[HEADER]).toEqual(SOURCE_COLUMNS[language]);
  });

  it("orders programs and facts by university and keeps the overall rank", async () => {
    const identity = ({ rank, program_name, university_name }: (typeof MIXED)[number]) => [rank, program_name, university_name];
    const university = column("University");
    const [programs, facts] = await create(exportOf("xlsx", MIXED));
    // Without a selection the best match is the first one.
    const names = BY_UNIVERSITY.map(({ program_name, rank }) => (rank === 1 ? `${program_name}\n${BEST[language].results}` : program_name));
    expect(programs.rows.slice(DATA).map((row) => [row[0], row[1], row[university]]))
      .toEqual(BY_UNIVERSITY.map(({ rank, university_name }, index) => [rank, names[index], university_name]));
    expect(facts.rows.slice(DATA).map((row) => row.slice(0, 3))).toEqual(BY_UNIVERSITY.flatMap((program) => FACTS.map(() => identity(program))));
  });

  // Every program of PROGRAMS has its own university, so the order is the rank.
  it("has one row per program, with numbers as numbers and no empty cell", () => {
    expect(rows.map((row) => [row[0], row[1], row[column("University")]])).toEqual(PROGRAMS.map((p, index) =>
      [p.rank, index === 0 ? `${p.program_name}\n${BEST[language].results}` : p.program_name, p.university_name]));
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
        else if (words[String(value)]) expect(shown).toMatch(words[String(value)]);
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
        const lines = shown.split("\n");
        expect(lines.filter((line) => !line.startsWith("• "))).toEqual([]);
        const parts = lines.map((line) => line.slice(2));
        expect(parts).toHaveLength(points.length);
        points.forEach(({ code, params }, position) => {
          used.add(code);
          expect(parts[position]).toMatch(pointPattern(code, language, (params as { count?: number }).count));
        });
      }
    });
    expect([...used].sort()).toEqual(Object.keys(POINTS.en).sort()); // the fixture covers every code
  });

  it("names every score part to read with care, together by reason", () => {
    const used = new Set<string>();
    PROGRAMS.forEach(({ components }, index) => {
      const expected = Object.entries(REASONS[language]).flatMap(([note, reason]) => {
        const names = components.flatMap((component, position) => (component.note === note ? [COMPONENTS[position][language]] : []));
        if (names.length) used.add(note);
        return names.length ? [`• ${reason}: ${names.join(", ")}`] : [];
      });
      expect(cell(index, column("Read with care"))).toBe(expected.join("\n"));
    });
    expect([...used].sort()).toEqual(Object.keys(REASONS.en).sort()); // the fixture covers every reason
  });

  it("says none when no score part needs care", async () => {
    const [program] = PROGRAMS;
    const components = program.components.map((component) => ({ ...component, status: "scored", note: null }) as typeof component);
    const [programs] = await create(exportOf("xlsx", [{ ...program, components }]));
    expect(programs.rows[DATA][column("Read with care")]).toBe(text.none);
  });

  it("lists every fact of every program with its status and source", () => {
    const facts = sheets[1].rows.slice(DATA);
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

    expect(programs.rows[DATA][column("Tuition per year (EUR)")]).toBe(1234);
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

/** Contract: docs/contracts.md, "Excel file", "Look". */
const TITLE = { en: "Program comparison", ro: "Comparație de programe" };

const channels = (color: string) => color.slice(1).match(/../g)!.map((part) => parseInt(part, 16));
const luminance = (color: string) => {
  const [r, g, b] = channels(color).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = ({ fill, color }: CellStyle) => {
  const [dark, light] = [luminance(color), luminance(fill ?? "#ffffff")].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};
/** 0 is red, 120 green and 240 blue. Null for white, black and greys. */
function hue(color: string | null): number | null {
  const [r, g, b] = channels(color ?? "#ffffff");
  const [high, spread] = [Math.max(r, g, b), Math.max(r, g, b) - Math.min(r, g, b)];
  if (spread < 8) return null;
  const sixth = high === r ? (g - b) / spread : high === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
  return (sixth * 60 + 360) % 360;
}
const between = (color: string | null, from: number, to: number) => {
  const own = hue(color);
  return own !== null && own >= from && own <= to;
};
const isGrey = (color: string) => {
  const values = channels(color);
  return Math.max(...values) - Math.min(...values) <= 32 && Math.max(...values) >= 60;
};

describe.each(LANGUAGES)("look of the Excel file in %s", (language) => {
  const text = TEXT[language];
  let sheets: Sheet[];
  beforeEach(async () => {
    setLanguage(language);
    sheets = await create(exportOf("xlsx"));
  });

  it("starts every sheet with the logo and the title, next to each other above the header", () => {
    for (const { name, rows, pictures, rowBottom, textLeft } of sheets) {
      expect(pictures.map(({ alt }) => alt), name).toEqual(["UniHub"]);
      const [logo] = pictures;
      expect(logo.type, "a picture inside the file").not.toBeNull();
      expect(logo.row).toBe(0);
      expect(logo.right - logo.left).toBeGreaterThan(0);
      expect(logo.bottom - logo.top).toBeGreaterThan(0);
      expect(logo.bottom, `${name}: the logo stays above the header`).toBeLessThanOrEqual(rowBottom(0) + 1);

      expect(rows[0].filter((value) => value !== null && value !== ""), name).toEqual([TITLE[language]]);
      const left = textLeft(0, rows[0].indexOf(TITLE[language]));
      if (left !== null) expect(left, `${name}: the title starts beside the logo`).toBeGreaterThanOrEqual(logo.right - 2);
    }
    expect(sheets[2].rows[HEADER]).toEqual([NAMES[language][2]]);
  });

  it("keeps the first two rows visible, and the first three columns of the programs", () => {
    expect(sheets.map(({ frozen }) => frozen)).toEqual([{ rows: 2, columns: 3 }, { rows: 2, columns: 0 }, { rows: 2, columns: 0 }]);
  });

  /** Regression guards: this look was approved after it was made. */
  const isBlueHue = (color: string | null) => between(color, 200, 230);
  const isWhite = (color: string | null) => (color ?? "#ffffff") === "#ffffff";
  const INDEX = COLUMNS.en.indexOf("Preference match index (0-100)");
  const PARTS = COLUMNS.en.indexOf("Fields of interest (max 25)");

  const GOLD_COLUMNS = [COLUMNS.en.indexOf("Program"), INDEX, COLUMNS.en.indexOf("University")];

  /** COMPARE-7. The files list MIXED as in BY_UNIVERSITY, so the best match is not always the first row. */
  const [first, second, third, fourth, fifth] = MIXED;
  const outside = 999_999;
  it.each([
    { selection: "no selection", selected: undefined, best: first, line: "results" },
    { selection: "nothing selected", selected: [], best: first, line: "results" },
    { selection: "one program", selected: [third], best: first, line: "results" },
    { selection: "one program and one that is not in the file", selected: [fifth, outside], best: first, line: "results" },
    { selection: "two programs", selected: [fifth, fourth], best: fourth, line: "compared" },
    { selection: "three programs", selected: [fourth, third, second], best: second, line: "compared" },
    { selection: "two programs and one that is not in the file", selected: [outside, fifth, third], best: third, line: "compared" },
    { selection: "the best one and another", selected: [third, first], best: first, line: "compared" },
  ] as const)("highlights only the best match with $selection", async ({ selected, best, line }) => {
    const ids = selected?.map((entry) => (typeof entry === "number" ? entry : entry.program_id));
    const [{ rows, styles }] = await create(exportOf("xlsx", MIXED), ids);
    BY_UNIVERSITY.forEach((program, position) => {
      const isBest = program === best;
      const [row, look] = [rows[DATA + position], styles[DATA + position]];
      expect(row[GOLD_COLUMNS[0]]).toBe(isBest ? `${program.program_name}\n${BEST[language][line]}` : program.program_name);
      expect(row[INDEX]).toBe(Math.round(program.match_score)); // still a number
      const gold = look.flatMap(({ fill }, c) => (between(fill, 35, 60) ? [c] : []));
      expect(gold, `gold cells of ${program.program_name}`).toEqual(isBest ? GOLD_COLUMNS : []);
      if (!isBest) return;
      expect(new Set(gold.map((c) => look[c].fill)).size).toBe(1);
      for (const c of gold) {
        expect(luminance(look[c].fill!), "light gold").toBeGreaterThan(0.6);
        expect(contrast(look[c])).toBeGreaterThanOrEqual(4.5);
      }
      // The other cells keep the stripe of the row.
      const others = new Set(look.filter((_, c) => !gold.includes(c)).map(({ fill }) => fill ?? "#ffffff"));
      expect(others.size).toBe(1);
      expect(isWhite([...others][0])).toBe(position % 2 === 0);
    });
    expect(JSON.stringify(rows).split("★")).toHaveLength(2);
  });

  it("highlights nothing in a file without programs", async () => {
    const [{ rows, styles }] = await create(exportOf("xlsx", []), [first.program_id, second.program_id]);
    expect(JSON.stringify(rows)).not.toContain("★");
    expect(styles.flat().filter(({ fill }) => between(fill, 35, 60))).toEqual([]);
  });

  it("says that gold marks the highest index and not an admission chance", () => {
    const lines = sheets[2].rows.flat().map(String);
    const [gold, index, admission] = { en: [/\bgold/i, /index/i, /admission/i], ro: [/\bauri/i, /indice/i, /admitere/i] }[language];
    const line = lines.find((text) => gold.test(text));
    expect(line, "a line about gold").toBeDefined();
    for (const word of [index, admission]) expect(line).toMatch(word);
  });

  it("has white text on dark blue headers, and on a lighter blue for the index and its parts", () => {
    const fills = sheets.map(({ rows, styles }) => rows[HEADER].map((_, c) => {
      expect(styles[HEADER][c].color).toBe("#ffffff");
      expect(styles[HEADER][c].bold).toBe(true);
      return styles[HEADER][c].fill;
    }));
    const isScore = (c: number) => c === INDEX || (c >= PARTS && c < PARTS + COMPONENTS.length);
    const score = new Set(fills[0].filter((_, c) => isScore(c)));
    const other = new Set([...fills[0].filter((_, c) => !isScore(c)), ...fills[1], ...fills[2]]);
    expect([score.size, other.size]).toEqual([1, 1]);
    const [[lighter], [dark]] = [[...score], [...other]];
    expect([lighter, dark].every(isBlueHue), `${lighter}, ${dark}`).toBe(true);
    expect(luminance(lighter!)).toBeGreaterThan(luminance(dark!) * 1.5);
  });

  it("has white and very light blue rows in turn, by program", () => {
    const stripe = (fills: (string | null)[], position: number, where: string) => {
      expect(new Set(fills.map((fill) => fill ?? "#ffffff")).size, `${where}: ${fills}`).toBe(1);
      if (position % 2 === 0) return expect(isWhite(fills[0]), where).toBe(true);
      expect(isBlueHue(fills[0]), `${where}: ${fills[0]}`).toBe(true);
      expect(luminance(fills[0]!), where).toBeGreaterThan(0.85);
    };
    const [programs, facts] = sheets;
    programs.styles.slice(DATA).forEach((row, position) =>
      // The best match, the first one here, has three gold cells.
      stripe(row.filter((_, c) => position > 0 || !GOLD_COLUMNS.includes(c)).map(({ fill }) => fill), position, `program ${position + 1}`));
    facts.styles.slice(DATA).forEach((row, position) =>
      // The status has its own colours when there is a value.
      stripe(row.filter((_, c) => c !== 5).map(({ fill }) => fill), Math.floor(position / FACTS.length), `fact ${position + 1}`));
  });

  it("has a bold blue index, and grey numbers only for middle values", () => {
    const seen = new Set<string>();
    PROGRAMS.forEach(({ components }, index) => {
      const styles = sheets[0].styles[DATA + index];
      expect(styles[INDEX].bold).toBe(true);
      expect(isBlueHue(styles[INDEX].color), styles[INDEX].color).toBe(true);
      components.forEach(({ id, status }, offset) => {
        if (status === "not_scored") return; // grey italics, tested below
        seen.add(status);
        expect(isGrey(styles[PARTS + offset].color), `${status} ${id}: ${styles[PARTS + offset].color}`).toBe(status === "neutral");
      });
    });
    expect([...seen].sort()).toEqual(["neutral", "scored"]);
  });

  it("prints on landscape A4 with the title rows, and the first three columns of the programs, on each page", () => {
    const A4 = "9";
    expect(sheets.map(({ print }) => print)).toEqual([["$1:$2", "$A:$C"], ["$1:$2"], ["$1:$2"]]
      .map((titles) => ({ paper: A4, orientation: "landscape", titles })));
  });

  it("explains the grey numbers, the grey italics, and green and amber", () => {
    const about = sheets[2].rows.flat().join(" ");
    const words = { en: [/grey/i, /italic/i, /green/i, /amber/i], ro: [/\bgri/i, /înclinat|cursiv|italic/i, /verde/i, /chihlimbar|portocaliu|galben/i] };
    for (const word of words[language]) expect(about).toMatch(word);
  });

  it("writes unknown, not scored and none in grey italics, and nothing else in the data", () => {
    const missing = [text.unknown, text.notScored, text.none];
    const seen = new Set<Cell>();
    for (const { rows, styles } of sheets.slice(0, 2)) {
      rows.slice(DATA).forEach((row, r) => row.forEach((value, c) => {
        const { italic, color } = styles[DATA + r][c];
        const isMissing = missing.includes(String(value));
        if (isMissing) seen.add(value);
        expect(italic, `${value}`).toBe(isMissing);
        if (isMissing) expect(isGrey(color), `${value}: ${color}`).toBe(true);
      }));
    }
    expect([...seen].sort()).toEqual([...missing].sort());
  });

  it("shows verified facts in green and others in amber", async () => {
    const verified = { value: 1234, status: "verified", source_url: "https://example.org/fees", retrieved_at: "2026-01-15", academic_year: "2026-2027" } as const;
    const [program] = PROGRAMS;
    const [, { rows, styles }] = await create(
      exportOf("xlsx", [{ ...program, facts: { ...program.facts, tuition_annual_eur: verified } } as typeof program]),
    );
    const colours = (row: number) => [styles[row][5].fill, styles[row][5].color];
    const green = (color: string | null) => between(color, 80, 170);
    const amber = (color: string | null) => between(color, 18, 60);

    const checked = colours(rows.findIndex((row) => row[4] === 1234));
    expect(checked.some(green), `verified: ${checked}`).toBe(true);
    expect(checked.some(amber), `verified: ${checked}`).toBe(false);
    const others = rows.flatMap((row, position) => (row[5] === text.notVerified ? [colours(position)] : []));
    expect(others.length).toBeGreaterThan(0);
    for (const other of others) {
      expect(other.some(amber), `not verified: ${other}`).toBe(true);
      expect(other.some(green), `not verified: ${other}`).toBe(false);
    }
  });

  it("keeps all text readable and uses no red", () => {
    for (const { name, rows, styles } of sheets) {
      rows.forEach((row, r) => row.forEach((value, c) => {
        if (value === null || value === "") return;
        const where = `${name}, row ${r + 1}, column ${c + 1}: ${value}`;
        const style = styles[r][c];
        expect(contrast(style), `${where} (${style.color} on ${style.fill})`).toBeGreaterThanOrEqual(4.5);
        for (const color of [style.fill, style.color]) {
          expect(between(color, 0, 14) || between(color, 340, 360), `${where}: red ${color}`).toBe(false);
        }
      }));
    }
  });
});
