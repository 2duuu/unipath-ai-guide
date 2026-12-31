/**
 * What is in the PDF and the Excel file of an estimate (docs/decisions/0036-cost-calculator.md, "The files"). They are the files that the browser would
 * download, read back. Everything is real except HTTP and the clock. The totals are the contract's; other numbers are worked out by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import { pdfText, readPdf, readXlsx, squash, type Cell, type PdfPage, type Sheet } from "@/test/readFiles";
import { readPng } from "@/test/readPng";
import { catchDownloads, main, page, resetDownloads, type Download } from "@/test/training";
import {
  COST_TEXT, EXAMPLE, PERIODS_EXAMPLE, TEST_DATA, atLeast, content, cost, costAccount, enter, fromRecords, inLei, money, openSaved, paid, periodName, scholarship, signedIn, startClock, testName, withCosts, type Content,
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
    text.files.heading, "Robotics, Synthetic University", "2027", text.housing.campus, "10", text.month, atLeast(language, 850), text.semester, atLeast(language, 4250),
    text.year, atLeast(language, 8500), periodName(language, "degree"), atLeast(language, 25_500), text.start, atLeast(language, 1850), text.files.tuitionYear, text.files.lost, atLeast(language, 9500),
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
    expect(whole).toContain(squash(text.means));
    for (const absent of [text.contains, text.invented, text.notConverted, "1 EUR ="]) expect(whole).not.toContain(squash(absent));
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
    for (const part of [text.missing, text.means, plan]) expect(everything).toContain(squash(part));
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
    // How the periods and the scholarship count is part of it.
    for (const part of [text.scholarship.slice(0, 4), text.periods.degree]) expect(sentences.join(" ").toLowerCase()).toContain(part.toLowerCase());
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

describe.each(LANGUAGES)("a scholarship in %s", (language) => {
  const text = COST_TEXT[language];
  const amount = (each: number) => money(language, each);
  const degree = periodName(language, "degree");
  const after = say(text.files.afterScholarship, { amount: amount(150), howOften: text.frequencies.month });

  it("is taken off the totals in both files, and has its place after the split", async () => {
    await openSaved({ ...PERIODS_EXAMPLE, program: "Robotics", scholarship: scholarship(150) }, language);
    const whole = pdfText(await pdf(language));
    expectInOrder(whole, [
      text.month, amount(550), text.semester, amount(2750), text.year, amount(5600), degree, amount(16_600), text.start, amount(700),
      text.files.tuitionYear, amount(1000), text.scholarship, amount(1500),
      text.split.title, text.split.together, amount(7100), text.scholarship, amount(1500), text.split.youPay, amount(5600), text.costs.rent,
    ]);
    expect(whole).toContain(squash(after));
    const [overview] = await excel(language);
    for (const [name, each] of [
      [text.month, 550], [text.semester, 2750], [text.year, 5600], [degree, 16_600], [text.start, 700], [text.split.together, 7100], [text.split.youPay, 5600],
    ] as const) expect(numbers(rowOf(overview, name)), name).toContain(each);
    // One in the totals and one below the split. The minus is open.
    expect(overview.rows.filter((row) => row.includes(text.scholarship)).map((row) => numbers(row).map(Math.abs))).toEqual([[1500], [1500]]);
    expect(textIn(overview)).toContain(squash(after));
  });

  it("is not in a file without one", async () => {
    await openSaved(PERIODS_EXAMPLE, language);
    const whole = pdfText(await pdf(language));
    expect(whole).not.toContain(squash(say(text.files.afterScholarship, { amount: "", howOften: "" }).split(":")[0]));
    const [overview] = await excel(language);
    for (const name of [text.scholarship, text.split.youPay]) expect(overview.rows.flat()).not.toContain(name);
  });

  it("without a rate is not taken off, and the files say so", async () => {
    costAccount.rates = {};
    await openSaved({ ...PERIODS_EXAMPLE, scholarship: scholarship(500, "month", "RON") }, language);
    const whole = pdfText(await pdf(language));
    expectInOrder(whole, [text.month, amount(700), text.year, amount(7100), text.split.title]);
    expect(whole).toContain(squash(text.scholarshipApart));
  });
});

describe.each(LANGUAGES)("an estimate in lei in %s", (language) => {
  const text = COST_TEXT[language];
  const lei = (amount: number) => inLei(language, amount);
  /** Everything is known. The kronor are 100 lei a month. */
  const value: Content = {
    ...NAMED, currency: "RON", homes: { ...NAMED.homes, campus: { ...NAMED.homes.campus, transport: paid("month", 200, { currency: "SEK" }) } },
    costs: { ...NAMED.costs, tuition: paid("year", 6000, { currency: "RON" }) },
  };
  const used = ["1 EUR = 5 RON", "1 EUR = 10 SEK"];

  it("has its totals and the rates that were used in the PDF", async () => {
    await openSaved(value, language);
    const whole = pdfText(await pdf(language));
    expectInOrder(whole, [
      text.month, lei(4950), text.semester, lei(24_750), text.year, lei(49_500), periodName(language, "degree"), lei(148_500), text.start, lei(9350),
      text.files.tuitionYear, lei(6000), text.files.lost, lei(54_500),
      text.split.title, text.groups[0], lei(32_500), text.split.together, lei(49_500), text.costs.rent, money(language, 650), lei(32_500),
    ]);
    for (const line of used) expect(whole).toContain(squash(line));
    for (const absent of ["CHF", "HUF", "≥", text.notConverted]) expect(whole).not.toContain(squash(absent));
  });

  it("has its totals as numbers in lei, and the rates that were used, in the Excel file", async () => {
    await openSaved(value, language);
    const [overview, costs] = await excel(language);
    for (const [name, amount] of [
      [text.month, 4950], [text.semester, 24_750], [text.year, 49_500], [periodName(language, "degree"), 148_500], [text.start, 9350], [text.files.tuitionYear, 6000],
      [text.files.lost, 54_500], [text.groups[0], 32_500],
    ] as const) {
      const row = rowOf(overview, name);
      expect(numbers(row), name).toContain(amount);
      expect(overview.styles[overview.rows.indexOf(row)][row.indexOf(amount)].numberFormat, name).toMatch(/^(?!.*€).*RON/);
    }
    expect(numbers(rowOf(costs, text.costs.rent))).toEqual(expect.arrayContaining([3250, 32_500]));
    expect(numbers(rowOf(costs, text.costs.tuition)), "typed in lei").toContain(6000);
    const everything = textIn(overview) + textIn(costs);
    for (const line of used) expect(everything).toContain(squash(line));
    for (const absent of ["CHF", "HUF", "≥"]) expect(everything).not.toContain(absent);
  });
});

describe("the Excel file", () => {
  it("has the totals, the shares and each cost's part as numbers", async () => {
    await openSaved(fromRecords("test-1"));
    const text = COST_TEXT.en;
    const [overview, costs] = await excel();
    for (const [name, amount] of [
      [text.month, 742], [text.semester, 3710], [text.year, 7520], [periodName("en", "degree"), 22_360], [text.start, 1110], [text.files.tuitionYear, 2000],
    ] as const) {
      expect(numbers(rowOf(overview, name)), name).toContain(amount);
    }
    for (const [index, [amount, share]] of [[3000, 40], [2000, 26], [200, 3], [2260, 30], [60, 1]].entries()) {
      const row = rowOf(overview, text.groups[index]);
      expect(numbers(row), text.groups[index]).toContain(amount);
      expectShare(row, share);
    }
    expect(numbers(rowOf(costs, text.costs.service_fees))).toEqual(expect.arrayContaining([6, 30, 60])); // a month, before arrival, a year
    expect(numbers(rowOf(costs, text.costs.tuition)), "also in the month").toEqual(expect.arrayContaining([200, 2000]));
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

/** The contract's colors: home, food, transport, university, other. */
const COLORS = ["#1d5fa8", "#eda100", "#1baf7a", "#4a3aa7", "#e34948"];
/** jsPDF rounds the colors a little. */
const isColor = (fill: string | null, color: string) =>
  fill !== null && [1, 3, 5].every((at) => Math.abs(parseInt(fill.slice(at, at + 2), 16) - parseInt(color.slice(at, at + 2), 16)) <= 2);
const boxOf = (points: { left: number; right: number; bottom: number; top: number }[]) => ({
  left: Math.min(...points.map(({ left }) => left)), right: Math.max(...points.map(({ right }) => right)),
  bottom: Math.min(...points.map(({ bottom }) => bottom)), top: Math.max(...points.map(({ top }) => top)),
});

describe("the ring", () => {
  it.each(LANGUAGES)("is a picture in the Excel file, next to the split, in %s", async (language) => {
    const { groups, split } = COST_TEXT[language];
    await openSaved(NAMED, language);
    const [overview, costs] = await excel(language);
    expect(costs.pictures).toHaveLength(1); // the logo
    const added = overview.pictures.filter(({ alt }) => alt !== "UniHub");
    expect([overview.pictures.length, added.length]).toEqual([2, 1]);
    const [ring] = added;
    for (const part of [groups[0], "76%", groups[1], "24%"]) expect(squash(ring.alt)).toContain(squash(part));
    const rowAt = (name: string) => overview.rows.findIndex((row) => row.includes(name));
    expect(ring.bottom).toBeGreaterThan(overview.rowBottom(rowAt(split.title)));
    expect(ring.top).toBeLessThan(overview.rowBottom(rowAt(split.together)));
    for (const [index, color] of COLORS.entries()) expect(overview.styles[rowAt(groups[index])][0].leftBorder, groups[index]).toBe(color);

    expect(ring.type).toBe("png");
    const { pixelsOf } = readPng(ring.bytes);
    const [home, food, ...others] = COLORS.map(pixelsOf);
    expect(others.map((pixels) => pixels.length)).toEqual([0, 0, 0]);
    expect(home.length / food.length, "76 to 24").toBeGreaterThan(2.7);
    expect(home.length / food.length, "76 to 24").toBeLessThan(3.7);
    // Clockwise from the top, the last quarter is at the top left. Rows are counted from the top.
    const middle = (pixels: typeof home, axis: "x" | "y") => pixels.reduce((sum, pixel) => sum + pixel[axis], 0) / pixels.length;
    for (const axis of ["x", "y"] as const) expect(middle(food, axis)).toBeLessThan(middle(home, axis));
  });

  it("has every part in the Excel file, also one of 1%", async () => {
    await openSaved(fromRecords("test-1"));
    const [overview] = await excel();
    const ring = overview.pictures.find(({ alt }) => alt !== "UniHub");
    expect(ring, "a picture besides the logo").toBeDefined();
    const { pixelsOf } = readPng(ring!.bytes);
    for (const color of COLORS) expect(pixelsOf(color).length, color).toBeGreaterThan(0);
  });

  it("is in neither file without a known share", async () => {
    await openSaved(content());
    const inColor = async () => (await pdf()).flatMap(({ shapes }) => shapes).filter(({ fill }) => COLORS.some((color) => isColor(fill, color)));
    expect((await excel())[0].pictures).toHaveLength(1);
    expect(await inColor()).toEqual([]);
    enter("en", "food", "200");
    expect((await excel())[0].pictures).toHaveLength(2);
    expect(await inColor()).not.toEqual([]);
  });

  it.each(LANGUAGES)("is in the PDF besides the bars, in their colors, in %s", async (language) => {
    await openSaved(NAMED, language);
    const found = (await pdf(language)).find(({ shapes }) => shapes.some(({ fill }) => isColor(fill, COLORS[0])));
    expect(found, "a page with the color of the home").toBeDefined();
    const { width, height, items, shapes } = found!;
    const [home, food] = COLORS.map((color) => shapes.filter(({ fill }) => isColor(fill, color)));
    const long = ({ left, right }: (typeof shapes)[number]) => right - left;
    const high = ({ top, bottom }: (typeof shapes)[number]) => top - bottom;
    const isBar = (one: (typeof shapes)[number], other: (typeof shapes)[number]) =>
      Math.abs(high(one) - high(other)) < 0.1 && Math.abs(one.left - other.left) < 0.1 && Math.abs(long(one) / long(other) - 76 / 24) < 0.2;
    const homeBar = home.find((one) => food.some((other) => isBar(one, other)));
    expect(homeBar, "bars in the colors of the ring").toBeDefined();
    const foodBar = food.find((other) => isBar(homeBar!, other));
    const [homeSlice, foodSlice] = [home.filter((each) => each !== homeBar), food.filter((each) => each !== foodBar)];
    expect([homeSlice.length > 0, foodSlice.length > 0], "slices besides the bars").toEqual([true, true]);

    const [ring, a, b] = [[...homeSlice, ...foodSlice], homeSlice, foodSlice].map(boxOf);
    expect(Math.abs((ring.right - ring.left) / (ring.top - ring.bottom) - 1), "as wide as high").toBeLessThan(0.1);
    // Clockwise from the top, the last quarter is at the top left. Positions are from the bottom.
    expect(b.left + b.right).toBeLessThan(a.left + a.right);
    expect(b.bottom + b.top).toBeGreaterThan(a.bottom + a.top);
    expect(Math.min(ring.left, ring.bottom)).toBeGreaterThanOrEqual(0);
    expect(ring.right).toBeLessThanOrEqual(width);
    expect(ring.top).toBeLessThanOrEqual(height);
    const inside = items.filter(({ x, y, width: size }) => x > ring.left && x + size < ring.right && y > ring.bottom && y < ring.top);
    expect(squash(inside.map(({ text }) => text).join(""))).toContain(squash(atLeast(language, 8500)));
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

  it("have amounts as they were typed, those without a rate, and the rates that were used with their day", async () => {
    costAccount.rates = { CHF: { per_euro: 0.95, date: "2024-02-29" }, HUF: { per_euro: 400, date: "2024-02-29" } };
    await openSaved(withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, personal: paid("month", 12.5), insurance: paid("month", 475, { currency: "SEK" }), materials: paid("year", 95, { currency: "CHF" }) }));
    const text = COST_TEXT.en;
    const words = pdfText(await pdf());
    expectInOrder(words, [text.split.title, text.costs.insurance, "475", text.costs.personal, "12.5", text.missing, text.notConverted, "SEK", "1 EUR = 0.95 CHF, European Central Bank, ", "2024"]);
    expect(words).not.toContain("HUF");
    const sheets = await excel();
    const cells = sheets.map(textIn).join("");
    for (const part of [text.notConverted, "SEK", "1 EUR = 0.95 CHF, European Central Bank, ", "2024", "12.5"]) expect(cells).toContain(squash(part));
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

  it.each(LANGUAGES)("never breaks an amount in the middle, also in forints, in %s", async (language) => {
    const rent = paid("month", 1111);
    await openSaved({ ...EXAMPLE, currency: "HUF", homes: { ...EXAMPLE.homes, campus: { ...EXAMPLE.homes.campus, rent } } }, language); // 400 forints for a euro
    const lines = (await pdf(language)).flatMap(({ items }) => items.map(({ text }) => squash(text)));
    // The end of a number, or of "HUF". The sign and the currency may stand on a line of their own.
    expect(lines.filter((line) => /^[.,]\d+|^\d{2,3}$|^\d{3}HUF$|^UF$|^F$/.test(line) && line !== "10"), "the rest of an amount").toEqual([]);
    // The rent of the year, the academic year and the whole degree.
    for (const amount of [4_444_000, 5_244_000, 15_732_000]) {
      const digits = money(language, amount).replace(/[€\s]/g, "");
      expect(lines.filter((line) => line.includes(digits)), digits).not.toEqual([]);
    }
  });

  it("has A4 pages and nothing outside them, also with 20 long names", async () => {
    const name = (index: number) => `${"Synthetic words ".repeat(7)}n${String(index).padStart(2, "0")}`;
    await openSaved({
      ...EXAMPLE, program: "W".repeat(200), university: "Synthetic Academy ".repeat(11).trim(),
      extras: Array.from({ length: 20 }, (_, index) => ({ name: name(index), from: null, cost: paid("month", 1000) })),
    });
    const pages = await pdf();
    for (const { width, height, items, shapes } of pages) {
      expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
      for (const { text, x, y, width: long } of items.filter((each) => each.text.trim())) {
        expect(x, text).toBeGreaterThanOrEqual(0);
        expect(x + long, text).toBeLessThanOrEqual(width);
        expect(y, text).toBeGreaterThan(0);
        expect(y, text).toBeLessThan(height);
      }
      expect(shapes.filter(({ left, right, bottom, top }) => left < 0 || right > width || bottom < 0 || top > height)).toEqual([]);
    }
    const whole = pdfText(pages);
    expect(whole).toContain("W".repeat(200));
    for (let index = 0; index < 20; index++) expect(whole).toContain(squash(name(index)));
  });
});
