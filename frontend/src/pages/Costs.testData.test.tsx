/**
 * Filling an estimate with the invented costs of a test university, and removing them in one step (docs/decisions/0036-cost-calculator.md).
 * The records are those of backend/data/sample_costs.json; the totals are the contract's, worked out by hand. Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { resetClock } from "@/test/applications";
import { textOf } from "@/test/quizResults";
import { main, page, seconds } from "@/test/training";
import {
  COST_TEXT, TEST_DATA, atLeast, choose, compared, content, cost, costAccount, costGroup, enter, expectPeriod, expectTotals, field, fromRecords, live, missing, money, openNew, openSaved,
  optionsOf, paid, press, queryCost, queryField, savedContent, signedIn, startClock, testName, totalRegion, type,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
  costAccount.testData = TEST_DATA;
});
afterEach(resetClock);

const own = COST_TEXT.en;
const fillWith = (language: Language, n: number) => choose(COST_TEXT[language].fillIn, testName(language, n));
const fillWithNone = () => {
  const select = field(own.fillIn);
  fireEvent.change(select, { target: { value: [...select.options].find((each) => !/\d/.test(textOf(each)))!.value } });
};
const specials = (language: Language) => page().queryAllByRole("button", { name: new RegExp(`^${COST_TEXT[language].add}`) });

describe.each(LANGUAGES)("a test university in %s", (language) => {
  const text = COST_TEXT[language];

  it("fills in every cost, marked as invented, and only its ID is saved", async () => {
    await openNew(language);
    expect(textOf(totalRegion(language))).not.toContain(text.contains);
    expect(optionsOf(text.fillIn)).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => testName(language, n))));
    type(text.university, "Synthetic University");
    fillWith(language, 1);
    await expectTotals(language, { month: money(language, 742), semester: money(language, 3710), year: money(language, 7520), degree: money(language, 22_360), start: money(language, 1110) });
    await expectPeriod(language, "year", { living: money(language, 5520), tuition: money(language, 2000) });
    expect(missing(language)).toEqual([]);
    expect(textOf(totalRegion(language))).toContain(text.contains);
    const rent = costGroup(text.costs.rent);
    expect(field(text.amount, rent).value).toBe("300");
    expect(textOf(rent)).toContain(text.invented);
    for (const name of Object.values(text.costs)) expect(textOf(costGroup(name)), name).not.toMatch(/official/i);
    await seconds(2.5);
    await waitFor(() => expect(savedContent()).toMatchObject({ test_university: "test-1", university: "" }));
    const { homes, costs } = savedContent();
    expect([...Object.values(homes), costs].flatMap((group) => Object.values(group)).filter(({ state, amount }) => state !== "record" || amount !== null)).toEqual([]);
  });

  it("lets the student change an amount, which is then the student's own", async () => {
    await openSaved(fromRecords("test-1"), language);
    enter(language, "rent", "400");
    await expectTotals(language, { month: money(language, 842) });
    expect(textOf(costGroup(text.costs.rent))).toContain(text.addedByYou);
    expect(textOf(costGroup(text.costs.rent))).not.toContain(text.invented);
    expect(textOf(costGroup(text.costs.food))).toContain(text.invented);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().homes.campus.rent).toMatchObject({ state: "amount", amount: 400 }));
    expect(savedContent().homes.campus.food).toMatchObject({ state: "record", amount: null });
  });

  it("offers its special costs instead of the country's", async () => {
    await openSaved(fromRecords("test-9"), language);
    await expectTotals(language, { month: money(language, 700), start: money(language, 2200), year: money(language, 8000) });
    for (const name of text.special) expect(textOf(main())).toContain(name);
    expect(textOf(main())).not.toContain("18.36");
    for (const left of [2, 1]) {
      expect(specials(language)).toHaveLength(left);
      fireEvent.click(specials(language)[0]);
      await waitFor(() => expect(specials(language)).toHaveLength(left - 1));
    }
    await expectTotals(language, { month: money(language, 715), start: money(language, 2255), year: money(language, 8190), lost: money(language, 8690) });
    expect(textOf(costGroup(text.special[0]))).toContain(text.invented);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().extras.map(({ from, cost: { state, amount } }) => [from, state, amount])).toEqual([
      ["Test Country 2/special/household_fee", "record", null], ["Test Country 2/special/registration", "record", null],
    ]));
  });

  it("fills in the trip there by car", async () => {
    await openSaved(fromRecords("test-10"), language);
    await expectTotals(language, { month: money(language, 500), start: money(language, 810), year: money(language, 5310) });
    for (const [name, amount] of [["arrival_travel", "220"], ["arrival_stay", "90"]] as const) {
      const inside = costGroup(text.costs[name]);
      expect(field(text.amount, inside)).toHaveValue(amount);
      expect(textOf(inside)).toContain(text.invented);
    }
  });

  it("shows a range as text", async () => {
    await openSaved(fromRecords("test-8"), language);
    await expectTotals(language, { month: money(language, 500, 560), year: money(language, 5600, 6320) });
    expect(textOf(costGroup(text.costs.rent))).toContain(money(language, 300, 360));
  });
});

describe("a test university", () => {
  it("is removed in one step, and what the student typed stays", async () => {
    await openSaved({ ...fromRecords("test-9"), extras: [
      { name: "", from: "Test Country 2/special/registration", cost: cost("once", { state: "record" }) }, { name: "Gym", from: null, cost: paid("month", 20) },
    ] });
    await expectTotals("en", { month: "€720" });
    fillWithNone();
    await expectTotals("en", { month: atLeast("en", 20) });
    expect(textOf(main())).not.toContain(own.invented);
    expect(textOf(main())).not.toContain(own.contains);
    expect(queryCost(own.special[1])).toBeNull();
    await seconds(2.5);
    // The rest is as in a new estimate, so the accommodation on the way is not paid.
    await waitFor(() => expect(savedContent()).toEqual(content({ extras: [{ name: "Gym", from: null, cost: paid("month", 20) }] })));
  });

  it("leaves nothing invented when the test data is off", async () => {
    costAccount.testData = { universities: [], records: [] };
    await openSaved({ ...fromRecords("test-9"), program: "Robotics", extras: [
      { name: "", from: "Test Country 2/special/registration", cost: cost("once", { state: "record" }) },
    ] });
    await expectTotals("en", { month: own.none, start: own.none, year: own.none });
    expect(queryField(own.fillIn)).toBeNull();
    expect(missing("en")).toHaveLength(15);
    expect(missing("en")).not.toContain(own.costs.arrival_stay);
    expect(textOf(main())).not.toContain(own.invented);
    expect(textOf(main())).not.toContain("Test registration");
  });

  it("has other costs for each way to live", async () => {
    await openSaved(fromRecords("test-6"));
    expect(compared("en", "campus")).toEqual(["€530", "€530"]);
    expect(compared("en", "off_campus")).toEqual(["€620", "€620"]);
    live("en", "off_campus");
    await expectTotals("en", { month: "€620" });
    expect(textOf(costGroup(own.costs.rent))).toContain(own.invented);
  });

  it("in another currency counts with the rate of the day, and not without one", async () => {
    costAccount.ratesFailure = { status: 500 };
    await openSaved(fromRecords("test-5"));
    await expectTotals("en", { start: atLeast("en", 50) });
    expect(textOf(totalRegion())).toContain(own.notConverted);
    costAccount.ratesFailure = null;
    await press(own.tryAgain);
    await expectTotals("en", { month: "€600", start: "€650", year: "€6,050" });
  });

  it("with a missing rent has the sign for at least", async () => {
    await openSaved(fromRecords("test-2"));
    await expectTotals("en", { month: "≥ €220", start: "≥ €420", year: "≥ €2,200" });
    expect(missing("en")).toContain(own.costs.rent);
    expect(within(costGroup(own.costs.rent)).queryByText(own.invented)).toBeNull();
  });
});
