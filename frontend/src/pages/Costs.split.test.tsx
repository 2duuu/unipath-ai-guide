/**
 * "What you pay for" on an open estimate: each part of the period and its share (docs/decisions/0036-cost-calculator.md, "The split" and "The chart").
 * Everything is real except HTTP and the clock. The shares themselves: src/lib/costSplit.test.ts, and of the ring: src/lib/costRing.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { resetClock } from "@/test/applications";
import { textOf } from "@/test/quizResults";
import { main, page } from "@/test/training";
import {
  COST_TEXT, EXAMPLE, PERIODS_EXAMPLE, atLeast, content, costGroup, enter, live, money, openSaved, paid, periodName, scholarship, showCost, signedIn, startClock, totalRegion, type, withCosts,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const table = (language: Language = "en") => page().getByRole("table", { name: COST_TEXT[language].split.title });
/** Each row under the names of the columns, as text. */
const rows = (language: Language = "en") => within(table(language)).getAllByRole("row").slice(1).map(textOf);
/** The contract's colors: home, food, transport, university, other. */
const [HOME, FOOD, TRANSPORT, UNIVERSITY, OTHER] = ["#1d5fa8", "#eda100", "#1baf7a", "#4a3aa7", "#e34948"];
const section = (language: Language = "en") => page().getByRole("region", { name: COST_TEXT[language].split.title });
/** The colors of the slices in each picture of the section that has any. */
const rings = (language?: Language) => [...section(language).querySelectorAll("svg")].map((svg) => ({
  svg, slices: [...svg.querySelectorAll("*")].flatMap((shape) => ["fill", "stroke"].map((name) => shape.getAttribute(name)?.toLowerCase()))
    .filter((color) => [HOME, FOOD, TRANSPORT, UNIVERSITY, OTHER].includes(color ?? "")),
})).filter(({ slices }) => slices.length);
const percent = (share: number) => new RegExp(`(?<!\\d)${share}\\s?%`);

describe.each(LANGUAGES)("what the student pays for in %s", (language) => {
  const text = COST_TEXT[language];
  const [home, food, transport, university, other] = text.groups;

  it("is a table with each part, its amount in the period and its share", async () => {
    await openSaved(EXAMPLE, language);
    showCost(language, "year");
    expect(page().getByRole("heading", { level: 2, name: text.split.title })).toBeInTheDocument();
    expect(within(table(language)).getAllByRole("columnheader").map(textOf)).toEqual([text.split.part, text.year, text.split.share]);
    const [first, second, third, fourth, fifth, last, ...more] = rows(language);
    expect(more).toEqual([]);
    // 6,500 and 2,000 of 8,500: 76.47 and 23.53. The ticket and the tuition are missing, and the rest is not paid.
    for (const [row, name, amount, share] of [[first, home, 6500, 76], [second, food, 2000, 24]] as const) {
      expect(row.startsWith(name), row).toBe(true);
      expect(row).toContain(money(language, amount));
      expect(row).toMatch(percent(share));
    }
    for (const [row, name] of [[third, transport], [fourth, university]]) {
      expect(row.startsWith(name), row).toBe(true);
      expect(row).toContain(text.split.notKnown);
      expect(row).not.toMatch(/\d/);
    }
    expect(fifth.startsWith(other), fifth).toBe(true);
    expect(last.startsWith(text.split.together), last).toBe(true);
    expect(last).toContain(atLeast(language, 8500));
    expect(textOf(main())).toContain(text.split.onlyKnown);

    // It follows what is typed, and without a gap the sentence is gone.
    enter(language, "transport", "50");
    enter(language, "tuition", "1400");
    for (const [period, tuition, together] of [["year", 1400, 10_000], ["month", 140, 1000], ["semester", 700, 5000], ["degree", 4200, 30_000]] as const) {
      showCost(language, period);
      await waitFor(() => expect(rows(language)[5]).toContain(money(language, together)));
      expect(within(table(language)).getAllByRole("columnheader").map(textOf)[1]).toBe(periodName(language, period));
      expect(rows(language)[3]).toContain(money(language, tuition));
      expect(rows(language)[3]).toMatch(percent(14));
    }
    expect(textOf(main())).not.toContain(text.split.onlyKnown);
  });

  it("is also a ring before the table, with the period in the middle", async () => {
    await openSaved(EXAMPLE, language);
    expect(rings(language).map(({ slices }) => slices)).toEqual([[HOME, FOOD]]);
    const [{ svg }] = rings(language);
    expect(svg.closest('[aria-hidden="true"]'), "the table says the same").not.toBeNull();
    expect(svg.compareDocumentPosition(table(language)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const [period, amount] of [["month", 850], ["year", 8500]] as const) {
      showCost(language, period);
      const besideTable = section(language).cloneNode(true) as HTMLElement;
      besideTable.querySelector("table")!.remove();
      expect(textOf(besideTable)).toContain(text[period]);
      expect(textOf(besideTable)).toContain(atLeast(language, amount));
    }

    // A part keeps its color when the one before it is missing, and its row has the same one.
    enter(language, "tuition", "1400");
    await waitFor(() => expect(rings(language).map(({ slices }) => slices)).toEqual([[HOME, FOOD, UNIVERSITY]]));
    const [, homeRow, foodRow, , universityRow] = within(table(language)).getAllByRole("row");
    for (const [row, color] of [[homeRow, HOME], [foodRow, FOOD], [universityRow, UNIVERSITY]] as const) {
      const rgb = `rgb(${[1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join(", ")})`;
      expect([color, rgb].some((each) => row.outerHTML.toLowerCase().includes(each)), `${color} in ${textOf(row)}`).toBe(true);
    }
  });

  it("has the scholarship and what is left to pay after the sum of the parts", async () => {
    await openSaved({ ...PERIODS_EXAMPLE, scholarship: scholarship(150) }, language);
    for (const [period, together, received, toPay] of [["month", 700, 150, 550], ["year", 7100, 1500, 5600]] as const) {
      showCost(language, period);
      const last = rows(language).slice(5);
      expect(last).toHaveLength(3);
      for (const [index, [name, amount]] of [[text.split.together, together], [text.scholarship, received], [text.split.youPay, toPay]].entries()) {
        expect(last[index].startsWith(String(name)), last[index]).toBe(true);
        expect(last[index]).toContain(money(language, amount));
      }
    }
    type(text.amount, "", costGroup(text.scholarship));
    await waitFor(() => expect(rows(language)).toHaveLength(6));
  });

  it("says that a very small part is under 1%", async () => {
    await openSaved(withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, materials: paid("year", 5) }), language);
    const row = rows(language)[3];
    expect(row).toContain(text.split.under);
    expect(row).not.toMatch(percent(0));
  });

  it("is only a sentence without any amount", async () => {
    await openSaved(content(), language);
    expect(textOf(main())).toContain(text.split.empty);
    expect(page().queryByRole("table", { name: text.split.title })).toBeNull();
    enter(language, "food", "200");
    await waitFor(() => expect(table(language)).toBeInTheDocument());
    expect(textOf(main())).not.toContain(text.split.empty);
  });
});

it("has no ring without a share, and a whole one for a single part", async () => {
  const notPaid = (group: typeof EXAMPLE.costs) => Object.fromEntries(Object.entries(group).map(([name, each]) => [name, { ...each, state: "not_paid" as const, amount: null }]));
  await openSaved(withCosts({ ...notPaid(EXAMPLE.homes.campus), ...notPaid(EXAMPLE.costs), food: paid("month", 0) }));
  expect(table(), "0 is a known amount").toBeInTheDocument();
  expect(rings()).toEqual([]);
  enter("en", "food", "200");
  await waitFor(() => expect(rings().map(({ slices }) => slices)).toEqual([[FOOD]]));
});

it("stands below the totals and above the ways to live, and has no home for a student at home", async () => {
  await openSaved(EXAMPLE);
  expect(totalRegion().compareDocumentPosition(table()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(table().compareDocumentPosition(page().getByRole("table", { name: COST_TEXT.en.compare })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  live("en", "home");
  enter("en", "food", "100");
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(rows()[0]).toMatch(/^Food/);
});
