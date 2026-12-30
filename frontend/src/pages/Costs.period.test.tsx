/**
 * The choice of the period and the scholarship on the page "Cost calculator" (docs/decisions/0036-cost-calculator.md, "The period and the scholarship").
 * Everything is real except HTTP and the clock. The amounts are the contract's example; the calculation itself: src/lib/costPeriod.test.ts.
 * The split: Costs.split.test.tsx. The table of the ways to live: Costs.test.tsx. The files: Costs.files.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { errorOf, resetClock } from "@/test/applications";
import { textOf, visit } from "@/test/quizResults";
import { main, page, seconds } from "@/test/training";
import {
  CALCULATOR, COST_TEXT, EXAMPLE, PERIODS, PERIODS_EXAMPLE, atLeast, choose, compared, cost, costAccount, costGroup, enter, expectPeriod, expectTotals, field, findTotal, money,
  openFromList, openNew, openSaved, optionsOf, paid, periodChoice, periodName, press, saved, savedContent, scholarship, showCost, signedIn, startClock, totalRegion, type, withCosts,
  type Period,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const own = COST_TEXT.en;
const total = (language: Language = "en") => textOf(totalRegion(language));
const WITH_SCHOLARSHIP = { ...PERIODS_EXAMPLE, scholarship: scholarship(150) };
/** The bar at the bottom of a phone. */
const bar = (language: Language, period: Period) => {
  const found = within(main()).getAllByRole("link").map(textOf).filter((text) => text.includes(periodName(language, period)));
  expect(found, `the bar with "${periodName(language, period)}"`).toHaveLength(1);
  return found[0];
};

describe.each(LANGUAGES)("the period in %s", (language) => {
  const text = COST_TEXT[language];

  it("is one month at first, and changes the total, its parts and the bar", async () => {
    await openSaved(WITH_SCHOLARSHIP, language);
    const isNamed = (name: string) => name.startsWith(text.showFor);
    const region = within(totalRegion(language));
    const [group] = [...region.queryAllByRole("radiogroup", { name: isNamed }), ...region.queryAllByRole("group", { name: isNamed })];
    expect(group, text.showFor).toBeDefined();
    expect(within(group).getAllByRole("radio")).toEqual(PERIODS.map((period) => periodChoice(language, period)));
    expect(PERIODS.map((period) => (periodChoice(language, period) as HTMLInputElement).checked)).toEqual([true, false, false, false]);
    for (const [period, living, tuition, received, toPay] of [
      ["month", 600, 100, 150, 550], ["semester", 3000, 500, 750, 2750], ["year", 6100, 1000, 1500, 5600], ["degree", 18_100, 3000, 4500, 16_600],
    ] as const) {
      await expectPeriod(language, period, {
        toPay: money(language, toPay), living: money(language, living), tuition: money(language, tuition), scholarship: money(language, received), start: money(language, 700),
      });
      expect(total(language).includes(text.notInIt), `${period}: ${text.notInIt}`).toBe(period === "month" || period === "semester");
      expect(bar(language, period)).toContain(money(language, toPay));
    }
  });

  it("can be a degree of one year", async () => {
    await openSaved({ ...PERIODS_EXAMPLE, years: 1 }, language);
    await expectPeriod(language, "degree", { toPay: money(language, 7100) }, 1);
    type(text.years, "5");
    await expectPeriod(language, "degree", { toPay: money(language, 35_100) }, 5);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().years).toBe(5));
  });
});

describe("the choice of the period", () => {
  it("stays from one estimate to another, and is not saved", async () => {
    saved({ ...WITH_SCHOLARSHIP, program: "Another" });
    const before = structuredClone(costAccount.estimates[0]);
    await openSaved({ ...PERIODS_EXAMPLE, program: "Robotics" });
    showCost("en", "semester");
    await expectPeriod("en", "semester", { toPay: "€3,500" });
    await seconds(2.5);
    await visit(CALCULATOR);
    await openFromList("Another");
    await findTotal();
    expect(periodChoice("en", "semester")).toBeChecked();
    await expectPeriod("en", "semester", { toPay: "€2,750" });
    await seconds(2.5);
    expect(costAccount.estimates[0]).toEqual(before);
    expect(costAccount.estimates[1].content).toEqual({ ...PERIODS_EXAMPLE, program: "Robotics" });
  });

  it("leaves what is paid once out of a month, and does not miss it there", async () => {
    await openSaved(withCosts({ ...PERIODS_EXAMPLE.homes.campus, ...PERIODS_EXAMPLE.costs, entry_fees: cost("once") }));
    await expectTotals("en", { month: "€700", semester: "€3,500", year: "≥ €7,100", degree: "≥ €21,100", start: "≥ €700" });
  });

  it.each(["0", "7", "2.5", "x"])("does not take %j for the years of study", async (typed) => {
    await openSaved(PERIODS_EXAMPLE);
    type(own.years, typed);
    await waitFor(() => expect(errorOf(field(own.years))).not.toBe(""));
    await seconds(2.5);
    expect(savedContent().years).toBe(3);
    type(own.years, "6");
    await waitFor(() => expect(errorOf(field(own.years))).toBe(""));
    await expectPeriod("en", "degree", { toPay: "€42,100" }, 6);
  });
});

describe.each(LANGUAGES)("the scholarship in %s", (language) => {
  const text = COST_TEXT[language];
  const group = () => costGroup(text.scholarship);

  it("is typed in the last part of the form, and taken off what the student pays", async () => {
    await openNew(language);
    expect(textOf(group())).toContain(text.scholarshipHint);
    expect(costGroup(text.costs.personal).compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING, "after the costs").toBeTruthy();
    expect([field(text.amount, group()).value, field(text.currency, group()).value]).toEqual(["", "EUR"]);
    const { month, semester, year, once } = text.frequencies;
    expect(optionsOf(text.howOften, group())).toEqual([month, semester, year, once]);
    enter(language, "rent", "650");
    await expectTotals(language, { month: atLeast(language, 650) });
    const received = new RegExp(`${text.scholarship}:?\\s?[-−–€\\d]`);
    expect(total(language), "no row without one").not.toMatch(received);

    type(text.amount, "750,5", group());
    choose(text.howOften, semester, group());
    await expectPeriod(language, "semester", { toPay: atLeast(language, 2500), scholarship: money(language, 751) }); // 3250 - 750.5 = 2499.5
    await expectPeriod(language, "month", { toPay: atLeast(language, 500), scholarship: money(language, 150) });
    await seconds(2.5);
    await waitFor(() => expect(savedContent().scholarship).toEqual(scholarship(750.5, "semester")));

    type(text.amount, "", group());
    await expectTotals(language, { month: atLeast(language, 650) });
    expect(total(language)).not.toMatch(received);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().scholarship.amount).toBeNull());
  });

  it("can cover everything that is known, which is never 'at least 0'", async () => {
    await openSaved({ ...EXAMPLE, scholarship: scholarship(900) }, language);
    await waitFor(() => expect(total(language)).toContain(text.covered));
    for (const period of PERIODS) {
      await expectPeriod(language, period, { start: atLeast(language, 1850) });
      expect(total(language)).toContain(text.covered);
      expect(total(language)).not.toContain(atLeast(language, 0));
      expect(bar(language, period), "nor 0").not.toMatch(/(?<![\d.,])0(?![\d.,])/);
    }
    // When everything is known, there is nothing to pay.
    enter(language, "transport", "50");
    enter(language, "tuition", "100");
    await expectTotals(language, { month: money(language, 0), year: money(language, 0) });
    expect(total(language)).not.toContain(text.covered);
  });

  it("without a rate is not taken off, and the page says so", async () => {
    costAccount.ratesFailure = { status: 500 };
    await openSaved({ ...PERIODS_EXAMPLE, scholarship: scholarship(500, "month", "RON") }, language);
    await waitFor(() => expect(total(language)).toContain(text.scholarshipApart));
    await expectTotals(language, { month: money(language, 700), year: money(language, 7100) });
    expect(compared(language, "campus")[0]).toBe(money(language, 700));
    costAccount.ratesFailure = null;
    await press(text.tryAgain);
    await expectPeriod(language, "month", { toPay: money(language, 600), scholarship: money(language, 100) });
    expect(total(language)).not.toContain(text.scholarshipApart);
    expect(total(language), "the rate was used").toContain(text.converted.split("{day}")[0].trim());
  });
});

describe("the scholarship", () => {
  it.each(["abc", "-5", "1000001"])("of %j has an error, and is none until it is right", async (typed) => {
    await openSaved(PERIODS_EXAMPLE);
    const input = () => field(own.amount, costGroup(own.scholarship));
    type(own.amount, typed, costGroup(own.scholarship));
    await waitFor(() => expect(errorOf(input())).not.toBe(""));
    expect(input()).toHaveValue(typed);
    await expectTotals("en", { month: "€700" });
    await seconds(2.5);
    expect(savedContent().scholarship.amount).toBeNull();
    type(own.amount, "150", costGroup(own.scholarship));
    expect(errorOf(input())).toBe("");
    await expectTotals("en", { month: "€550" });
  });

  it("is taken off each way to live, but not off the money before arrival", async () => {
    const value = structuredClone(WITH_SCHOLARSHIP);
    value.homes.home = { food: paid("month", 100), transport: cost("month", { state: "not_paid" }) };
    await openSaved(value);
    await waitFor(() => expect(compared("en", "campus")).toEqual(["€550", "€700"]));
    expect(compared("en", "home")).toEqual(["€50", "€100"]);
    showCost("en", "degree");
    expect(compared("en", "campus")).toEqual(["€16,600", "€700"]);
    const headers = within(page().getByRole("table", { name: own.compare })).getAllByRole("columnheader").map(textOf);
    expect(headers.slice(-2)).toEqual([periodName("en", "degree"), own.start]);
  });

  it("is also taken off when a deposit is lost, in the year and the degree", async () => {
    await openSaved(withCosts({ ...PERIODS_EXAMPLE.homes.campus, ...PERIODS_EXAMPLE.costs, deposit: paid("once", 800) }, { scholarship: scholarship(150) }));
    for (const period of ["month", "semester"] as const) {
      showCost("en", period);
      expect(total()).not.toContain(own.lost);
    }
    await expectPeriod("en", "year", { toPay: "€5,600", lost: "€6,400" });
    await expectPeriod("en", "degree", { toPay: "€16,600", lost: "€17,400" });
  });
});
