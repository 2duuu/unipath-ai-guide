/**
 * What is in the PDF and the Excel file of an estimate (docs/decisions/0036-cost-calculator.md, "The files"). They are the files that the browser would
 * download, read back. Everything is real except HTTP and the clock. The totals are the contract's; other numbers are worked out by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { resetClock } from "@/test/applications";
import { textOf } from "@/test/quizResults";
import { pdfText, readPdf, readXlsx, squash, type Cell, type PdfPage, type Sheet } from "@/test/readFiles";
import { catchDownloads, main, page, resetDownloads, type Download } from "@/test/training";
import {
  COST_TEXT, EXAMPLE, TEST_DATA, atLeast, cost, costAccount, enter, fromRecords, money, openSaved, paid, signedIn, startClock, testName, withCosts, type Content,
} from "@/test/costs";

vi.setConfig({ testTimeout: 30_000 });
let downloads: Download[];
beforeEach(() => {
  startClock();
  signedIn("guided_support"); // as many files as a test needs
  costAccount.testData = TEST_DATA;
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  vi.unstubAllGlobals();
});

async function download(format: "pdf" | "xlsx", language: Language = "en") {
  downloads.length = 0;
  fireEvent.click(page().getByRole("button", { name: COST_TEXT[language].files[format] }));
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  return new Uint8Array(await downloads[0].blob.arrayBuffer());
}
const pdf = async (language?: Language): Promise<PdfPage[]> => readPdf(await download("pdf", language));
/** Reading it fails if there is a formula in it. */
const excel = async (language?: Language): Promise<Sheet[]> => readXlsx(await download("xlsx", language));

/** These parts follow each other in the text, whatever the white space is. */
function expectInOrder(whole: string, parts: string[]) {
  let from = 0;
  for (const part of parts) {
    const at = whole.indexOf(squash(part), from);
    expect(at, `"${part}" after "${whole.slice(Math.max(0, from - 60), from)}"`).toBeGreaterThanOrEqual(0);
    from = at + squash(part).length;
  }
}
const textIn = ({ rows }: Sheet) => squash(rows.flat().filter((cell) => cell !== null).join(" "));
/** The first row with exactly this name in a cell. */
function rowOf({ name: sheet, rows }: Sheet, name: string): Cell[] {
  const found = rows.find((row) => row.includes(name));
  expect(found, `a row "${name}" in "${sheet}"`).toBeDefined();
  return found!;
}
const numbers = (row: Cell[]) => row.filter((cell): cell is number => typeof cell === "number").map((cell) => Math.round(cell * 100) / 100);
/** A share is a number, as 40 or as 0.4 in the format of a percentage. */
const expectShare = (row: Cell[], share: number) => expect(numbers(row).some((each) => each === share || each === share / 100), `${share}% in ${row}`).toBe(true);

const NAMED: Content = { ...EXAMPLE, program: "Robotics", university: "Synthetic University" };

describe.each(LANGUAGES)("the owner's example in %s", (language) => {
  const text = COST_TEXT[language];
  const [home, food] = text.groups;
  const first = [
    text.files.heading, "Robotics, Synthetic University", "2027", text.housing.campus, "10", text.month, atLeast(language, 850), text.start, atLeast(language, 1850),
    text.year, atLeast(language, 8500), text.withTuition, atLeast(language, 8500), text.lost, atLeast(language, 9500),
    text.split.title, home, money(language, 6500), "76%", food, money(language, 2000), "24%", text.split.notKnown, text.split.together, atLeast(language, 8500),
  ];
  const plan = { en: "offer", ro: "ofert" }[language];

  it("is in the PDF, in the order of the contract", async () => {
    await openSaved(NAMED, language);
    const whole = pdfText(await pdf(language));
    expectInOrder(whole, [
      ...first, text.costs.rent, money(language, 650), text.frequencies.month, money(language, 6500), text.costs.utilities, text.files.notPaid,
      text.costs.transport, text.files.notKnown, text.costs.tuition, text.files.notKnown,
      text.missing, text.costs.transport, text.costs.tuition, plan,
    ]);
    for (const absent of [text.contains, text.invented, text.notConverted]) expect(whole).not.toContain(squash(absent));
  });

  it("is in the Excel file, with numbers for what is known exactly", async () => {
    await openSaved(NAMED, language);
    const sheets = await excel(language);
    expect(sheets.map(({ name }) => name)).toEqual(text.files.sheets);
    const [overview, costs] = sheets;
    expectInOrder(textIn(overview), [text.files.heading, "Robotics, Synthetic University", "2027", text.housing.campus, "10", text.month, text.split.title, home, food]);
    expect(rowOf(overview, text.month).map((cell) => squash(String(cell)))).toContain(squash(atLeast(language, 850)));
    expect(numbers(rowOf(overview, home))).toContain(6500);
    expectShare(rowOf(overview, home), 76);

    const rent = numbers(rowOf(costs, text.costs.rent));
    expect(rent.filter((each) => each === 650).length, "in the month and before arrival").toBeGreaterThanOrEqual(2);
    expect(rent).toContain(6500);
    for (const [name, words] of [[text.costs.transport, text.files.notKnown], [text.costs.tuition, text.files.notKnown], [text.costs.utilities, text.files.notPaid]]) {
      expect(rowOf(costs, name), name).toContain(words);
      expect(numbers(rowOf(costs, name)), `${name} is never 0`).toEqual([]);
    }
    const everything = textIn(overview) + textIn(costs);
    for (const part of [text.missing, plan]) expect(everything).toContain(squash(part));
  });

  it("is explained in the PDF as on the page", async () => {
    await openSaved(NAMED, language);
    const title = [...main().querySelectorAll("*")].filter((each) => textOf(each) === text.files.how).at(-1);
    expect(title, text.files.how).toBeDefined();
    const button = title!.closest("button");
    if (button) fireEvent.click(button);
    let part = title!;
    while (![...part.querySelectorAll("p, li, dd")].some((each) => textOf(each) !== text.files.how)) part = part.parentElement!;
    const sentences = [...part.querySelectorAll("p, li, dd")].map(textOf).filter((each) => each !== text.files.how);
    const whole = pdfText(await pdf(language));
    for (const sentence of sentences) expect(whole).toContain(squash(sentence));
  });
});

describe.each(LANGUAGES)("a test university in %s", (language) => {
  const text = COST_TEXT[language];

  it("is marked as invented in both files, and a range is text", async () => {
    await openSaved(fromRecords("test-8"), language);
    const range = money(language, 500, 560);
    expectInOrder(pdfText(await pdf(language)), [
      text.files.heading, testName(language, 8), text.contains, text.month, range, text.split.title, "66%", "34%", text.costs.rent, money(language, 300, 360), text.invented,
    ]);
    const [overview, costs] = await excel(language);
    expectInOrder(textIn(overview), [testName(language, 8), text.contains, text.split.title]);
    expect(rowOf(overview, text.month).map((cell) => squash(String(cell)))).toContain(squash(range));
    expect(textIn({ ...costs, rows: [rowOf(costs, text.costs.rent)] })).toContain(squash(text.invented));
  });
});

describe.each(LANGUAGES)("the trip to the university in %s", (language) => {
  const text = COST_TEXT[language];
  const { transport, arrival_travel, arrival_stay, travel_home } = text.costs;

  it("is in both files, between the public transport and the trips home", async () => {
    await openSaved(fromRecords("test-10"), language);
    expectInOrder(pdfText(await pdf(language)), [
      text.split.title, transport, arrival_travel, money(language, 220), text.frequencies.once, arrival_stay, money(language, 90), text.frequencies.once, travel_home,
    ]);
    const [overview, costs] = await excel(language);
    expect(numbers(rowOf(overview, text.start))).toContain(810);
    expect(numbers(rowOf(overview, text.groups[2]))).toContain(310);
    for (const [name, amount] of [[arrival_travel, 220], [arrival_stay, 90]] as const) {
      expect(numbers(rowOf(costs, name)).filter((each) => each === amount).length, "before arrival and in the year").toBeGreaterThanOrEqual(2);
    }
  });

  it("says in both files what is not known and what is not paid", async () => {
    await openSaved({ ...NAMED, costs: { ...NAMED.costs, arrival_travel: cost("once") } }, language);
    expectInOrder(pdfText(await pdf(language)), [
      text.split.title, arrival_travel, text.files.notKnown, arrival_stay, text.files.notPaid, travel_home, text.missing, arrival_travel,
    ]);
    const [, costs] = await excel(language);
    expect(rowOf(costs, arrival_travel)).toContain(text.files.notKnown);
    expect(rowOf(costs, arrival_stay)).toContain(text.files.notPaid);
  });
});

describe("the Excel file", () => {
  it("has the totals, the shares and each cost's part as numbers", async () => {
    await openSaved(fromRecords("test-1"));
    const text = COST_TEXT.en;
    const [overview, costs] = await excel();
    for (const [name, amount] of [[text.month, 542], [text.start, 1110], [text.year, 5520], [text.tuitionYear, 2000], [text.withTuition, 7520]] as const) {
      expect(numbers(rowOf(overview, name)), name).toContain(amount);
    }
    for (const [index, [amount, share]] of [[3000, 40], [2000, 26], [200, 3], [2260, 30], [60, 1]].entries()) {
      const row = rowOf(overview, text.groups[index]);
      expect(numbers(row), text.groups[index]).toContain(amount);
      expectShare(row, share);
    }
    expect(numbers(rowOf(costs, text.costs.service_fees))).toEqual(expect.arrayContaining([6, 30, 60])); // a month, before arrival, a year
  });

  it("says whether a deposit is paid back", async () => {
    const said: string[] = [];
    for (const refundable of [true, false, null]) {
      costAccount.estimates = [];
      cleanup();
      await openSaved({ ...EXAMPLE, homes: { ...EXAMPLE.homes, campus: { ...EXAMPLE.homes.campus, deposit: paid("once", 1000, { refundable }) } } });
      const [, costs] = await excel();
      said.push(rowOf(costs, COST_TEXT.en.costs.deposit).filter((cell) => typeof cell === "string" && /back/i.test(cell)).join(" "));
    }
    expect(said).not.toContain("");
    expect(new Set(said).size).toBe(3);
  });

  it("keeps a name that starts with = as text", async () => {
    const program = '=HYPERLINK("https://example.org","x")';
    await openSaved({ ...EXAMPLE, program, extras: [{ name: "=1+1", from: null, cost: paid("month", 20) }] });
    const [overview, costs] = await excel();
    expect(overview.rows.flat()).toContain(program);
    expect(numbers(rowOf(costs, "=1+1"))).toContain(200);
  });
});

describe("both files", () => {
  it("have what is on the page now, before it is saved", async () => {
    await openSaved(EXAMPLE);
    enter("en", "rent", "700");
    const [, costs] = await excel();
    expect(numbers(rowOf(costs, COST_TEXT.en.costs.rent))).toContain(7000);
    expect(costAccount.estimates[0].content.homes.campus.rent.amount, "not saved yet").toBe(650);
  });

  it("have amounts as they were typed, those without a rate, and the rates with their day", async () => {
    await openSaved(withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, personal: paid("month", 12.5), insurance: paid("month", 475, { currency: "SEK" }), materials: paid("year", 95, { currency: "CHF" }) }, {
      rates: { CHF: { per_euro: 0.95, date: "2024-02-29" } },
    }));
    const text = COST_TEXT.en;
    const words = pdfText(await pdf());
    expectInOrder(words, [text.split.title, text.costs.insurance, "475", text.costs.personal, "12.5", text.missing, text.notConverted, "SEK", "0.95", "2024"]);
    const sheets = await excel();
    const cells = sheets.map(textIn).join("");
    for (const part of [text.notConverted, "SEK", "CHF", "0.95", "2024", "12.5"]) expect(cells).toContain(squash(part));
    expect(numbers(rowOf(sheets[1], text.costs.materials)), "95 CHF are 100 euros").toContain(100);
  });
});

describe("the PDF", () => {
  it("shows the split as bars, as long as the shares", async () => {
    await openSaved(NAMED);
    const shapes = (await pdf()).flatMap((each) => each.shapes).filter(({ fill, bottom, top }) => fill && fill !== "#ffffff" && top - bottom < 30);
    const size = ({ left, right, bottom, top }: (typeof shapes)[number]) => ({ width: right - left, height: top - bottom });
    const isPair = shapes.some((one) => shapes.some((other) => {
      const [a, b] = [size(one), size(other)];
      return b.width > 0 && Math.abs(a.height - b.height) < 0.1 && a.width / b.width > 3 && a.width / b.width < 3.4; // 76 to 24
    }));
    expect(isPair, "a bar for the home and one for the food").toBe(true);
  });

  it("has A4 pages and nothing outside them, also with 20 long names", async () => {
    const name = (index: number) => `${"Synthetic words ".repeat(7)}n${String(index).padStart(2, "0")}`;
    await openSaved({
      ...EXAMPLE, program: "W".repeat(200), university: "Synthetic Academy ".repeat(11).trim(),
      extras: Array.from({ length: 20 }, (_, index) => ({ name: name(index), from: null, cost: paid("month", 1000) })),
    });
    const pages = await pdf();
    for (const { width, height, items } of pages) {
      expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
      for (const { text, x, y, width: long } of items.filter((each) => each.text.trim())) {
        expect(x, text).toBeGreaterThanOrEqual(0);
        expect(x + long, text).toBeLessThanOrEqual(width);
        expect(y, text).toBeGreaterThan(0);
        expect(y, text).toBeLessThan(height);
      }
    }
    const whole = pdfText(pages);
    expect(whole).toContain("W".repeat(200));
    for (let index = 0; index < 20; index++) expect(whole).toContain(squash(name(index)));
  });
});
