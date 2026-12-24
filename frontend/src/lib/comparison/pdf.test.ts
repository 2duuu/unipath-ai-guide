/** The real PDF file, read back with pdf.js. Contract: docs/contracts.md, "PDF file". */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCopy, setLanguage } from "@/i18n";
import {
  BY_UNIVERSITY, COMPONENTS, LANGUAGES, MIXED, POINTS, PROGRAMS, RAW_ID, TEXT, countFacts, exportOf, type Language,
} from "@/test/comparisonFixtures";
import { count, pdfText, pdfWords, readPdf, squash, type PdfPage, type PdfShape, type PdfText } from "@/test/readFiles";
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

/** Contract: docs/contracts.md, "Files" in "Comparison page". Sizes and distances are in points. */
const MM = 72 / 25.4;
const COUNTS = Array.from({ length: 12 }, (_, index) => index + 1);
const LAYOUTS = ["each at its own university", "all at one university"] as const;
type Layout = (typeof LAYOUTS)[number];
const letter = (index: number) => String.fromCharCode(65 + index);
/** All of one length, so that they take the same number of lines. */
const ordinary = (index: number) => ({ program_name: `Applied Informatics ${letter(index)}`, university_name: `Example University ${letter(index)}` });
/** As long as the longest names in the catalog, with the letters of both languages. */
const longest = (index: number) => ({
  program_name: `${"Știința și Ingineria Synthetic Materials and Management of Water Networks".slice(0, 61).trim().padEnd(62, "s")} ${letter(index)}`,
  university_name: `${"Universitatea Națională Example University of Sciences and Technology Studies".slice(0, 61).trim().padEnd(62, "s")} ${letter(index)}`,
});
const chosen = (n: number, layout: Layout, names = ordinary): ComparisonProgram[] =>
  Array.from({ length: n }, (_, index) => ({
    ...PROGRAMS[index % 5],
    ...names(index),
    program_id: 5000 + index,
    rank: index + 1,
    ...(layout === "all at one university"
      ? { university_id: 7000, university_name: names(25).university_name }
      : { university_id: 7000 + index }),
  }));

/** The pieces of text that a text is written with. The page has to show it exactly once. */
function piecesOf({ items }: PdfPage, text: string): PdfText[] {
  const owners = items.flatMap((item) => [...squash(item.text)].map(() => item));
  const all = [...squash(items.map((item) => item.text).join(""))].join("");
  expect(count(all, squash(text)), `times "${text}" is on the page`).toBe(1);
  const start = [...all.slice(0, all.indexOf(squash(text)))].length;
  return [...new Set(owners.slice(start, start + [...squash(text)].length))];
}
const sizeOf = (page: PdfPage, text: string) => {
  const sizes = new Set(piecesOf(page, text).map(({ size }) => Number(size.toFixed(2))));
  expect(sizes.size, `sizes of "${text}"`).toBe(1);
  return [...sizes][0];
};
const baseline = (page: PdfPage, text: string) => piecesOf(page, text)[0].y;
const visible = (page: PdfPage) => page.items.filter(({ text }) => text.trim());
/** The box around the letters: capitals above the baseline, tails and commas below it. */
const boxOf = ({ text, x, y, width, size }: PdfText) => ({ text, left: x, right: x + width, bottom: y - 0.2 * size, top: y + 0.75 * size });
/** Blank strips across the page between two texts, from top to bottom. */
function blanks(page: PdfPage) {
  const boxes = visible(page).map(boxOf).sort((a, b) => b.top - a.top);
  let bottom = boxes[0].bottom;
  return boxes.slice(1).flatMap((box) => {
    const blank = { from: bottom, height: bottom - box.top };
    bottom = Math.min(bottom, box.bottom);
    return blank.height > 0 ? [blank] : [];
  });
}

const isBlue = (color: string | null) => {
  const [r, g, b] = (color ?? "#000000").slice(1).match(/../g)!.map((part) => parseInt(part, 16));
  return b > g && g > r && b - r > 60;
};
/** The logo's square. Blue bars and lines may be on any page. */
const blueSquares = ({ shapes }: PdfPage) => shapes.filter(({ fill, left, right, bottom, top }) =>
  isBlue(fill) && right - left > 5 * MM && Math.abs((right - left) / (top - bottom) - 1) < 0.05);
const around = (shapes: PdfShape[]) => ({
  left: Math.min(...shapes.map(({ left }) => left)),
  right: Math.max(...shapes.map(({ right }) => right)),
  bottom: Math.min(...shapes.map(({ bottom }) => bottom)),
  top: Math.max(...shapes.map(({ top }) => top)),
});

describe.each(LANGUAGES)("first page of the PDF file in %s", (language) => {
  const made = new Map<string, Promise<PdfPage[]>>();
  const pagesFor = (n: number, layout: Layout, names = ordinary) => {
    const key = `${n} ${layout} ${names.name}`;
    if (!made.has(key)) made.set(key, create(language, chosen(n, layout, names)));
    return made.get(key)!;
  };
  const texts = () => {
    setLanguage(language);
    return getCopy().comparison;
  };

  it("opens with the logo, which no other page has", async () => {
    const [first, ...others] = await pagesFor(3, LAYOUTS[0]);
    const word = piecesOf(first, "UniHub");
    const [left, middle] = [word[0].x, word[0].y + 0.35 * word[0].size];
    expect(word.every(({ y }) => Math.abs(y - word[0].y) < 1), "the word is on one line").toBe(true);
    expect(Math.max(...visible(first).map(({ y }) => y)) - word[0].y, "distance from the top text").toBeLessThan(20);

    const beside = first.shapes.filter((shape) => shape.right <= left + 1 && shape.bottom < middle && shape.top > middle);
    const blue = beside.filter(({ fill }) => isBlue(fill));
    expect(blue.length, "blue shapes to the left of the word").toBeGreaterThan(0);
    const square = around(blue);
    const [width, height] = [square.right - square.left, square.top - square.bottom];
    expect(width / height).toBeGreaterThan(0.95);
    expect(width / height).toBeLessThan(1.05);
    expect(width).toBeGreaterThan(5 * MM);
    expect(square.left).toBeGreaterThanOrEqual(18 * MM - 1);
    expect(left - square.right, "distance between the square and the word").toBeLessThan(width);

    const cap = first.shapes.filter((shape) =>
      !isBlue(shape.fill ?? shape.stroke) && shape.left >= square.left && shape.right <= square.right
      && shape.bottom >= square.bottom && shape.top <= square.top);
    expect(cap.length, "shapes of the graduation cap on the square").toBeGreaterThan(0);
    expect((around(cap).right - around(cap).left) / width).toBeGreaterThan(0.4);

    expect(blueSquares(first), "the logo, as the other pages are searched for it").toHaveLength(1);
    for (const page of others) {
      expect(pdfText([page])).not.toContain("UniHub");
      expect(blueSquares(page)).toEqual([]);
    }
  });

  it.each(LAYOUTS)("has all of 1 to 12 programs, %s, and the details start on page 2", async (layout) => {
    for (const n of COUNTS) {
      const programs = chosen(n, layout);
      const [first, second] = await pagesFor(n, layout);
      const words = pdfWords([first]);
      for (const { program_name, university_name, match_score, rank } of programs) {
        piecesOf(first, program_name);
        piecesOf(first, university_name);
        expect(words, `${n} programs`).toMatch(new RegExp(`(?<![\\d.,])${Math.round(match_score)}(?![.,]?\\d)`));
        expect(words, `${n} programs`).toMatch(new RegExp(`(?<!\\d)${rank}\\s*${OF[language]}\\s*21(?!\\d)`));
      }
      expect(pdfText([first])).not.toContain(squash(texts().breakdown));
      expect(pdfText([second]), `page 2 with ${n} programs`).toContain(squash(texts().breakdown));
      expect(pdfText([second])).toContain(squash(programs[0].program_name));
    }
  }, 60_000);

  // Regression guards: this look was approved after it was made.
  it.each(LAYOUTS)("lists the strong and weak points of 1 to 3 programs, %s", async (layout) => {
    for (const n of [1, 2, 3]) {
      // Few enough points for three programs on one page: three of each, and the third only four strong ones.
      const programs = chosen(n, layout).map((entry, index) => {
        const { strengths, weaknesses } = PROGRAMS[[3, 3, 1][index]];
        return { ...entry, strengths, weaknesses };
      });
      const text = pdfText([(await create(language, programs))[0]]);
      const { strengths, weaknesses } = texts();
      for (const title of [strengths, weaknesses]) expect(count(text, squash(title)), `${title}, ${n} programs`).toBe(n);
      for (const code of new Set(programs.flatMap((entry) => [...entry.strengths, ...entry.weaknesses]).map((point) => point.code))) {
        // The text before a label or number; the rest is tested with the pages about each program.
        const own = programs.filter((entry) => [...entry.strengths, ...entry.weaknesses].some((point) => point.code === code)).length;
        expect(count(text, squash(`• ${POINTS[language][code].split("{")[0]}`)), `${code}, ${n} programs`).toBe(own);
      }
    }
  }, 30_000);

  it("has white column titles on a dark blue bar", async () => {
    const [first] = await pagesFor(3, LAYOUTS[0]);
    const { excel, scoreLabel } = texts();
    for (const title of [excel.program, scoreLabel]) {
      expect(first.written, title).toContainEqual({ text: title, color: "#ffffff" });
      const item = first.items.find(({ text }) => text === title)!;
      const bar = first.shapes.find(({ fill, left, right, bottom, top }) =>
        isBlue(fill) && left <= item.x && right >= item.x + item.width && bottom <= item.y && top >= item.y + 0.7 * item.size);
      expect(bar, `bar behind "${title}"`).toBeDefined();
    }
  });

  it("has a striped grey bar and a grey number for middle values, and a blue bar for the others", async () => {
    const program = PROGRAMS[1]; // two middle values, seven scored parts
    const [, page] = await create(language, [program]);
    const numbers = page.written.filter(({ text }) => /^\d+[.,]\d\s*\/\s*\d+$/.test(text.trim()));
    expect(numbers).toHaveLength(program.components.length);
    program.components.forEach(({ id, status }, index) => {
      const middle = status === "neutral";
      const [r, g, b] = numbers[index].color.slice(1).match(/../g)!.map((part) => parseInt(part, 16));
      const grey = Math.max(r, g, b) - Math.min(r, g, b) <= 32 && Math.max(r, g, b) >= 60;
      expect(grey, `number of ${id}: ${numbers[index].color}`).toBe(middle);

      const name = page.items.find(({ text }) => squash(text) === squash(COMPONENTS[index][language]))!;
      const row = page.shapes.filter(({ left, bottom, top }) =>
        left > name.x + name.width && bottom < name.y + name.size && top > name.y);
      const [, bar] = row.filter(({ fill }) => fill); // the first is the track behind it
      expect(bar, `bar of ${id}`).toBeDefined();
      expect(isBlue(bar.fill), `bar of ${id}: ${bar.fill}`).toBe(!middle);
      const stripes = row.filter(({ stroke, left, right }) => stroke && left >= bar.left - 1 && right <= bar.right + 1);
      if (middle) expect(stripes.length, `stripes of ${id}`).toBeGreaterThan(3);
      else expect(stripes, `stripes of ${id}`).toEqual([]);
    });
  });

  it.each(LAYOUTS)("has larger text and more space for fewer programs, %s", async (layout) => {
    const sizes: number[] = [];
    const steps: number[] = [];
    for (const n of COUNTS) {
      const programs = chosen(n, layout);
      const [first] = await pagesFor(n, layout);
      const names = programs.map(({ program_name }) => sizeOf(first, program_name));
      expect(new Set(names).size, `sizes of the ${n} names`).toBe(1);
      expect(new Set(programs.map(({ university_name }) => sizeOf(first, university_name))).size).toBe(1);
      sizes.push(names[0]);
      if (n > 1) steps.push(baseline(first, programs[0].program_name) - baseline(first, programs[1].program_name));
    }
    expect(sizes[0]).toBeGreaterThanOrEqual(20);
    expect(sizes[1]).toBeGreaterThanOrEqual(20);
    expect(sizes, "name sizes for 1 to 12 programs").toEqual([...sizes].sort((a, b) => b - a));
    expect(sizes[11]).toBeLessThan(sizes[1]);
    steps.slice(1).forEach((step, index) =>
      expect(step, `distance between ${index + 3} programs`).toBeLessThanOrEqual(steps[index] + 1));
    expect(steps[10]).toBeLessThan(steps[0] / 2);
  }, 60_000);

  it.each(LAYOUTS)("shares the space evenly and leaves no gap at the bottom, %s", async (layout) => {
    for (const n of COUNTS) {
      const programs = chosen(n, layout);
      const [first] = await pagesFor(n, layout);
      const lines = programs.map(({ program_name }) => baseline(first, program_name));
      const steps = lines.slice(1).map((y, index) => lines[index] - y);
      if (steps.length) expect(Math.max(...steps) - Math.min(...steps), `distances between ${n} programs: ${steps}`).toBeLessThan(4);

      const last = lines[n - 1];
      const highest = (part: { height: number }[]) => Math.max(0, ...part.map(({ height }) => height));
      const above = highest(blanks(first).filter(({ from }) => from > last));
      const below = highest(blanks(first).filter(({ from }) => from <= last));
      expect(below, `gap under ${n} programs, with ${above} above`).toBeLessThanOrEqual(above * 1.25 + 12);
    }
  }, 60_000);

  it.each([1, 2, 6, 12])("says at the top that the index is no admission chance and has the notes at the bottom, with %i programs", async (n) => {
    const pages = await pagesFor(n, LAYOUTS[0]);
    const [first] = pages;
    const programs = chosen(n, LAYOUTS[0]);
    const top = Math.max(...piecesOf(first, programs[0].university_name).map(({ y }) => y));
    const intro = squash(visible(first).filter(({ y }) => y > top).map(({ text }) => text).join(" ")).toLowerCase();
    expect(intro).toContain(squash(NO_CHANCE[language]));

    const { about, rounded, pdf } = texts();
    const notes = [about.unknown, about.unverified, about.points, rounded].flatMap((note) => piecesOf(first, note)).map(({ y }) => y);
    const number = baseline(first, pdf.page(1, pages.length));
    const last = Math.min(...piecesOf(first, programs[n - 1].program_name).map(({ y }) => y));
    expect(Math.max(...notes), "first note, under the last program").toBeLessThan(last);
    expect(Math.min(...notes), "last note, above the page number").toBeGreaterThan(number);
    expect(Math.min(...notes) - number, "distance from the last note to the page number").toBeLessThan(20 * MM);
  });

  describe.each(LAYOUTS)("%s", (layout) => {
    it.each([["ordinary", ordinary], ["the longest", longest]] as const)("keeps %s names apart, inside the margins and at least 8 pt", async (_, names) => {
      for (const n of [1, 2, 6, 12]) {
        const programs = chosen(n, layout, names);
        if (names === longest) for (const { program_name, university_name } of programs) expect([program_name.length, university_name.length]).toEqual([64, 64]);
        const [first, second] = await pagesFor(n, layout, names);
        for (const { program_name, university_name } of programs) {
          piecesOf(first, program_name);
          piecesOf(first, university_name);
        }
        expect(new Set(programs.map(({ program_name }) => sizeOf(first, program_name))).size).toBe(1);
        expect(pdfText([second])).toContain(squash(texts().breakdown));

        const items = visible(first);
        for (const { text, size } of items) expect(size, `size of "${text}" with ${n} programs`).toBeGreaterThanOrEqual(7.99);
        const boxes = [...items.map(boxOf), ...first.shapes.filter(({ fill }) => isBlue(fill)).map((shape) => ({ ...shape, text: "logo" }))];
        boxes.forEach((box, index) => {
          const inside = box.left >= 18 * MM - 1 && box.right <= first.width - 18 * MM + 1 && box.bottom >= 9 * MM && box.top <= first.height - 9 * MM;
          expect(inside, `"${box.text}" inside the margins with ${n} programs: ${JSON.stringify(box)}`).toBe(true);
          const over = items.map(boxOf).slice(index + 1).find((other) =>
            Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1
            && Math.min(box.top, other.top) - Math.max(box.bottom, other.bottom) > 1);
          expect(over && `"${over.text}" is over "${box.text}" with ${n} programs`).toBeUndefined();
        });
      }
    }, 60_000);
  });

  it("uses one size for short and long names on the same page", async () => {
    const mixed = chosen(4, LAYOUTS[0]).map((entry, index) => (index % 2 ? { ...entry, ...longest(index) } : entry));
    const [first] = await create(language, mixed);
    expect(new Set(mixed.map(({ program_name }) => sizeOf(first, program_name))).size).toBe(1);
    expect(new Set(mixed.map(({ university_name }) => sizeOf(first, university_name))).size).toBe(1);
  });

  it.each([13, 24])("loses none of %i programs", async (n) => {
    const programs = chosen(n, LAYOUTS[0], longest);
    const pages = await create(language, programs, 24);
    const start = pages.findIndex((page) => pdfText([page]).includes(squash(texts().breakdown)));
    expect(start).toBeGreaterThanOrEqual(1);
    if (n === 13) expect(start, "overview pages").toBeLessThanOrEqual(2);
    const [overview, details] = [pdfText(pages.slice(0, start)), pdfText(pages.slice(start))];
    for (const { program_name, university_name } of programs) {
      for (const name of [program_name, university_name]) {
        expect(count(overview, squash(name)), name).toBe(1);
        expect(count(details, squash(name)), name).toBe(1);
      }
    }
    for (const { text, size } of pages.slice(0, start).flatMap(visible)) expect(size, text).toBeGreaterThanOrEqual(7.99);
  }, 30_000);

  it("leaves the pages about each program as they were", async () => {
    const withoutNumber = ({ items, shapes }: PdfPage, number: number, pages: number) =>
      ({ items: items.filter(({ text }) => squash(text) !== squash(texts().pdf.page(number, pages))), shapes });
    const few = await pagesFor(1, LAYOUTS[0]);
    const many = await pagesFor(6, LAYOUTS[0]);
    const [page, same] = [withoutNumber(few[1], 2, few.length), withoutNumber(many[1], 2, many.length)];
    expect(same).toEqual(page); // the size of the first page's text does not reach them
    const { program_name, university_name } = ordinary(0);
    expect([sizeOf(few[1], program_name), sizeOf(few[1], university_name), sizeOf(few[1], texts().breakdown)]).toEqual([17, 11, 12]);
  });
});
