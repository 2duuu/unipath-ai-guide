/**
 * The cost calculator against the real API, in both languages (docs/decisions/0036-cost-calculator.md, 0040-two-packages.md): a free account, the owner's example with
 * its totals, the whole degree, a scholarship, the same in lei, a file in both formats, a reload and deleting. On desktop only the keyboard is used; on mobile the screen is 320 px wide. Then a test university, with the API that
 * has the invented costs. All names, amounts and exchange rates are invented.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { pdfText, readPdf, readXlsx, squash } from "../src/test/readFiles";
import all from "../src/test/costsText.json" with { type: "json" };

type Language = keyof typeof all;
type CostName = keyof typeof all.en.costs;
type Period = keyof typeof all.en.periods;
const PERIODS: Period[] = ["month", "semester", "year", "degree"];
/** The API with the test universities (playwright.config.ts). */
const API_WITH_TEST_DATA = "http://127.0.0.1:8085";
const CALCULATOR = "/cost-calculator";
const UNIVERSITY = "Synthetic Academy", PROGRAM = "Synthetic robotics";
const NOT_PAID: CostName[] = [
  "utilities", "arrival_travel", "travel_home", "university_deposit", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal", "tuition",
];
/** The totals of the owner's example, worked out by hand. */
const TOTALS = {
  en: { month: "≥ €850", start: "≥ €1,850", year: "≥ €8,500", complete: "€860", degree: "€25,800", afterScholarship: "€22,800", left: "€760", lei: "RON 3,800" },
  ro: { month: "≥ 850 €", start: "≥ 1.850 €", year: "≥ 8.500 €", complete: "860 €", degree: "25.800 €", afterScholarship: "22.800 €", left: "760 €", lei: "3.800 RON" },
};
/** 5 lei for a euro. */
const RATES = { RON: { per_euro: 5, date: "2026-12-30" } };

const say = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** Moves focus with Tab only. */
async function tabTo(target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 200; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

/** A new account without a package, signed in on every page of this test, in this language. */
async function signIn(page: Page, language: Language, api = "") {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const response = await page.request.post(`${api}/api/auth/register`, { data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" } });
  expect(response.ok(), `register: ${response.status()}`).toBe(true);
  const { access_token: token } = await response.json();
  await page.context().addInitScript(([value, code]) => {
    localStorage.setItem("access_token", value);
    localStorage.setItem("unihub.language", code);
  }, [token, language]);
  const headers = { Authorization: `Bearer ${token}` };
  return {
    estimates: async () => (await (await page.request.get(`${api}/api/costs`, { headers })).json()).estimates,
  };
}

/** The page in one language. A label may go on, for example with the name of its cost. */
function calculator(page: Page, language: Language) {
  const text = all[language];
  const main = page.getByRole("main");
  const escaped = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const starting = (label: string) => new RegExp(`^${escaped(label)}(?!\\p{L})`, "u");
  const total = main.getByRole("region", { name: text.total, exact: true });
  const cost = (name: CostName) => main.getByRole("group", { name: text.costs[name], exact: true });
  return {
    text, main, total, cost,
    amount: (name: CostName) => cost(name).getByLabel(starting(text.amount)),
    /** Only what can be filled in: a part of the page can have the same name, such as "University". */
    field: (label: string, inside: Locator = main) => inside.getByLabel(starting(label)).and(page.locator("input, select")),
    /** A link or a button. */
    control: (name: string | RegExp) => main.getByRole("button", { name }).or(main.getByRole("link", { name })).first(),
    /** The amount stands directly after its name. The space in "850 €" does not break. */
    expectTotal: (label: string, amount: string) =>
      expect.poll(async () => (await total.innerText()).replace(/\s+/g, " ")).toMatch(new RegExp(`${escaped(label)}:? ?${escaped(amount)}(?!\\d)`)),
    /** The choice of the period, which is one month at first. */
    period: (name: keyof typeof text.periods) => total.getByRole("radio", { name: text.periods[name], exact: true }),
  };
}

for (const language of ["en", "ro"] as const) {
  test(`a student works out what studying costs, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const { text, main, total, cost, amount, field, control, expectTotal, period } = calculator(page, language);
    const totals = TOTALS[language];
    const press = async (target: Locator, key = "Enter") => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press(key);
    };
    /** With the arrow keys, from the choice that has the focus after Tab. */
    const choosePeriod = async (from: Period, to: Period) => {
      if (isMobile) await period(to).check();
      else {
        await tabTo(period(from));
        const steps = PERIODS.indexOf(to) - PERIODS.indexOf(from);
        for (let step = 0; step < Math.abs(steps); step++) await page.keyboard.press(steps > 0 ? "ArrowDown" : "ArrowUp");
      }
      await expect(period(to)).toBeChecked();
    };
    const typeInto = async (target: Locator, value: string) => {
      if (isMobile) return target.fill(value);
      await tabTo(target);
      await page.keyboard.type(value);
    };
    const problems: string[] = [];
    const isPrivate = /Synthetic/;
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (isPrivate.test(message.text())) problems.push(message.text());
    });
    page.on("request", (request) => {
      if (isPrivate.test(decodeURIComponent(request.url()))) problems.push(request.url());
    });
    page.on("dialog", (dialog) => dialog.accept());
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    await page.route("**/api/costs/rates", (route) => route.fulfill({ json: { rates: RATES } }));
    const { estimates } = await signIn(page, language);

    // Open without a package.
    await page.goto(CALCULATOR);
    await expect(page.getByRole("heading", { level: 1, name: text.title, exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(control(text.new)).toBeVisible();
    await expect(main.locator("a[href='/packages']")).toHaveCount(0);
    await noOverflow(page);

    // The owner's example.
    await press(control(text.new));
    await expect(total).toBeVisible();
    await noOverflow(page);
    await typeInto(field(text.university), UNIVERSITY);
    await typeInto(field(text.program), PROGRAM);
    await typeInto(amount("rent"), "650");
    for (const [name, value] of [["deposit", "1000"], ["food", "200"]] as const) await typeInto(amount(name), value);
    const howOften = field(text.howOften, cost("transport"));
    if (!isMobile) await tabTo(howOften);
    await howOften.selectOption({ label: text.frequencies.semester });
    await expect(cost("arrival_stay").getByRole("checkbox")).toBeChecked(); // from the start
    for (const name of NOT_PAID) await press(cost(name).getByRole("checkbox"), "Space");
    await expectTotal(text.month, totals.month);
    await expectTotal(text.start, totals.start);
    await choosePeriod("month", "year");
    await expectTotal(text.year, totals.year);
    await choosePeriod("year", "month");
    await expect(total).toContainText(text.missing);
    await expect(total).toContainText(text.means);
    await noOverflow(page);
    if (!isMobile) await expect(total).toBeInViewport(); // beside the form
    await expect(main.getByText(text.saved, { exact: true })).toBeVisible();

    // From what is missing to its field.
    await press(total.getByRole("button", { name: text.costs.transport, exact: true }).first());
    await expect(amount("transport")).toBeFocused();
    await expect(amount("transport")).toBeInViewport();
    await page.keyboard.type("50");
    await expectTotal(text.month, totals.complete);
    await expect.poll(async () => (await estimates())[0]?.content.homes.campus.transport.amount).toBe(50);
    if (isMobile) {
      // The bar at the bottom has the monthly total and leads to all of them.
      const bar = page.getByRole("link").filter({ hasText: new RegExp(totals.complete.replace(" ", "\\s")) });
      await expect(bar).toBeInViewport();
      await bar.click();
      await expect(page.getByRole("region", { name: text.total, exact: true })).toBeInViewport();
    }

    // The whole degree, and what is left of it after a scholarship. The page fits with the longest amounts.
    const degree = say(text.degree, { n: 3 });
    await choosePeriod("month", "degree");
    await expectTotal(degree, totals.degree);
    await typeInto(field(text.amount, main.getByRole("group", { name: text.scholarship, exact: true })), "100");
    await expectTotal(degree, totals.afterScholarship);
    await noOverflow(page);
    await choosePeriod("degree", "month");
    await expectTotal(text.month, totals.left);
    await expect.poll(async () => (await estimates())[0]?.content.scholarship).toEqual({ amount: 100, currency: "EUR", frequency: "month" });

    // The same in lei, with the rate of the day.
    const totalsIn = field(text.totalsIn);
    if (!isMobile) await tabTo(totalsIn);
    await totalsIn.selectOption("RON");
    await expectTotal(text.month, totals.lei);
    await expect(total).toContainText(text.converted.split("{day}")[0].trim());
    await expect(total).not.toContainText(text.notConverted);
    await expect.poll(async () => (await estimates())[0]?.content.currency).toBe("RON");
    await noOverflow(page);

    // Each file is one of the three exports of the package.
    const download = async (format: "pdf" | "xlsx", left: number) => {
      const downloading = page.waitForEvent("download");
      await press(main.getByRole("button", { name: text.files[format], exact: true }));
      const file = await downloading;
      expect(file.suggestedFilename()).toMatch(new RegExp(`^${text.files.name}-\\d{4}-\\d{2}-\\d{2}\\.${format}$`));
      await expect(main.getByText(text.files.ready, { exact: true })).toBeVisible();
      await expect(main).toContainText(say(text.files.left, { left, limit: 3 }));
      return readFile(await file.path());
    };
    await expect(main).toContainText(say(text.files.left, { left: 3, limit: 3 }));
    const pdf = pdfText(await readPdf(await download("pdf", 2)));
    for (const part of [text.files.heading, `${PROGRAM}, ${UNIVERSITY}`, totals.lei, "1 EUR = 5 RON"]) expect(pdf).toContain(squash(part));
    const [overview] = readXlsx(await download("xlsx", 1));
    expect(overview.name).toBe(text.files.sheets[0]);
    expect(overview.rows.flat()).toContain(3800);
    await noOverflow(page);

    // A reload keeps it, and it can be deleted.
    await page.reload();
    await expectTotal(text.month, totals.lei);
    await page.goto("/contact"); // the same address again would be a reload, which opens the estimate
    await page.goto(CALCULATOR);
    await press(main.getByRole("link", { name: new RegExp(`^${PROGRAM}, ${UNIVERSITY}`) }));
    await expect(amount("rent")).toHaveValue("650");
    await expectTotal(text.month, totals.lei);
    await press(main.getByRole("button", { name: text.deleteOne, exact: true }));
    await expect(main.getByText(text.deleted, { exact: true })).toBeVisible();
    await expect(main.getByText(PROGRAM)).toHaveCount(0);
    expect(await estimates()).toEqual([]);
    await noOverflow(page);

    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href, document.title]))).not.toMatch(isPrivate);
    expect(problems).toEqual([]);
  });
}

test("a test university fills in invented costs, which are removed in one step", async ({ page, isMobile }) => {
  const { text, main, total, cost, amount, field, control, expectTotal, period } = calculator(page, "en");
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  await page.route("**/api/**", async (route) => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${API_WITH_TEST_DATA}${pathname}${search}` }) });
  });
  const { estimates } = await signIn(page, "en", API_WITH_TEST_DATA);
  await page.goto(CALCULATOR);
  await control(text.new).click();
  await field(text.fillIn).selectOption({ label: say(text.testUniversity, { n: 9 }) });
  await expectTotal(text.month, "€700");
  await expectTotal(text.start, "€2,200");
  await expect(total).toContainText(text.contains);
  await expect(cost("rent")).toContainText(text.invented);
  await noOverflow(page);
  for (const left of [1, 0]) {
    await main.getByRole("button", { name: new RegExp(`^${text.add}`) }).first().click();
    await expect(main.getByRole("button", { name: new RegExp(`^${text.add}`) })).toHaveCount(left);
  }
  await expectTotal(text.month, "€715");
  await expectTotal(text.start, "€2,255");
  await period("year").check();
  await expectTotal(text.year, "€8,190");
  await period("month").check();
  await amount("rent").fill("600");
  await expectTotal(text.month, "€815");
  await expect(cost("rent")).toContainText(text.addedByYou);
  await expect.poll(async () => (await estimates())[0]?.content.homes.campus.rent.amount).toBe(600);
  expect((await estimates())[0].content.homes.campus.food).toMatchObject({ state: "record", amount: null });
  await noOverflow(page);

  await field(text.fillIn).selectOption({ index: 0 });
  await expectTotal(text.month, "≥ €600");
  await expect(main.getByText(text.invented)).toHaveCount(0);
  await expect(total).not.toContainText(text.contains);
});

for (const language of ["en", "ro"] as const) {
  test(`amounts in another currency without a rate fit on a screen of 320 px, in ${language}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "about a phone");
    await page.setViewportSize({ width: 320, height: 640 });
    const { text, main, total, cost, amount, field, control, period } = calculator(page, language);
    await signIn(page, language);
    await page.goto(CALCULATOR);
    await control(text.new).click();
    await expect(total).toBeVisible();
    await amount("rent").fill("200000");
    await field(text.currency, cost("rent")).selectOption("HUF");
    for (const [name, shown] of [["year", /2[.,]000[.,]000/], ["degree", /6[.,]000[.,]000/]] as const) {
      await period(name).check();
      await expect(main.getByRole("table").first()).toContainText(shown);
      await noOverflow(page);
    }
  });
}

for (const language of ["en", "ro"] as const) {
  test(`totals in forints fit on a screen of 320 px, in ${language}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "about a phone");
    await page.setViewportSize({ width: 320, height: 640 });
    const { text, main, total, amount, field, control, period } = calculator(page, language);
    await page.route("**/api/costs/rates", (route) => route.fulfill({ json: { rates: { HUF: { per_euro: 400, date: "2026-12-30" } } } }));
    await signIn(page, language);
    await page.goto(CALCULATOR);
    await control(text.new).click();
    await expect(total).toBeVisible();
    for (const [name, value] of [["rent", "650"], ["food", "200"], ["tuition", "9000"]] as const) await amount(name).fill(value);
    await field(text.totalsIn).selectOption("HUF");
    for (const [name, shown] of [["month", /700[.,]000/], ["semester", /3[.,]500[.,]000/], ["year", /7[.,]000[.,]000/], ["degree", /21[.,]000[.,]000/]] as const) {
      await period(name).check();
      await expect(main.getByRole("table").first()).toContainText(shown);
      await noOverflow(page);
      // Nothing sticks out of its white box either.
      const box = main.getByRole("region", { name: text.split.title, exact: true });
      expect(await box.evaluate((element) => element.scrollWidth - element.clientWidth), name).toBeLessThanOrEqual(0);
    }
  });
}

for (const language of ["en", "ro"] as const) {
  test(`a total in lei with a scholarship fits on a screen of 320 px, in ${language}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "about a phone");
    await page.setViewportSize({ width: 320, height: 640 });
    const { text, main, total, amount, field, control, period } = calculator(page, language);
    await page.route("**/api/costs/rates", (route) => route.fulfill({ json: { rates: { RON: { per_euro: 5, date: "2026-12-30" } } } }));
    await signIn(page, language);
    await page.goto(CALCULATOR);
    await control(text.new).click();
    await expect(total).toBeVisible();
    await amount("rent").fill("650");
    await amount("food").fill("200");
    await field(text.amount, main.getByRole("group", { name: text.scholarship, exact: true })).fill("100");
    await field(text.totalsIn).selectOption("RON");
    await period("year").check();
    await expect(main.getByRole("table").first()).toContainText(/37[.,]500/);
    await noOverflow(page);
    const box = main.getByRole("region", { name: text.split.title, exact: true });
    expect(await box.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  });
}

for (const language of ["en", "ro"] as const) {
  test(`the monthly total at the bottom never covers what has the focus, in ${language}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "the bar is only on narrow screens");
    await page.setViewportSize({ width: 320, height: 640 });
    const { total, control, text } = calculator(page, language);
    await signIn(page, language);
    await page.goto(CALCULATOR);
    await control(text.new).click();
    const how = total.locator("summary");
    // The control before it has the focus, and the bar covers it.
    await total.getByRole("button").last().focus();
    await how.evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().top - innerHeight + element.clientHeight + 10));
    await page.keyboard.press("Tab");
    await expect(how).toBeFocused();
    await expect.poll(() => how.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    })).toBe(true);
  });

  test(`each share has a bar that can be read on a tablet, in ${language}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "about a width of 768 px");
    await page.setViewportSize({ width: 768, height: 1024 });
    const { main, amount, control, text } = calculator(page, language);
    await signIn(page, language);
    await page.goto(CALCULATOR);
    await control(text.new).click();
    await amount("rent").fill("650");
    await amount("food").fill("200");
    // Home has 76%. A bar of a few pixels says nothing.
    const bar = main.getByRole("table").first().getByRole("row").nth(1).locator('[aria-hidden="true"] > span');
    await expect.poll(async () => Math.round((await bar.boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(30);
  });
}

for (const language of ["en", "ro"] as const) {
  test(`a free student has room for three estimates and sees what comes after them, in ${language}`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { text, main, total, control } = calculator(page, language);
    page.on("dialog", (dialog) => dialog.accept());
    const { estimates } = await signIn(page, language);
    await page.goto(CALCULATOR);
    for (let count = 1; count <= 3; count++) {
      await control(text.new).click();
      await expect(total).toBeVisible();
      // Going to the same address again is a reload, which keeps the estimate open.
      await main.locator("a[href='/cost-calculator']").first().click();
    }
    await expect(main.getByText(say(text.freeLimit, { free: 3, n: 10 }))).toBeVisible();
    await expect(main.getByText(text.payForOne)).toBeVisible();
    await expect(main.locator("a[href='/packages']")).toHaveCount(1);
    await expect(control(text.new)).toHaveCount(0);
    await noOverflow(page);
    expect(await estimates()).toHaveLength(3);

    await main.getByRole("link", { name: say(text.numbered, { n: 1 }) }).click();
    await main.getByRole("button", { name: text.deleteOne, exact: true }).click();
    await expect(control(text.new)).toBeVisible();
    await expect(main.getByText(text.payForOne)).toHaveCount(0);
    expect(await estimates()).toHaveLength(2);
  });
}
