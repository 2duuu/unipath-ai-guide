/**
 * What the browser makes of a saved estimate ("The estimate in the browser" in docs/decisions/0036-cost-calculator.md).
 * The expected amounts are worked out by hand; those of the test universities are in the contract.
 */
import { describe, expect, it } from "vitest";
import { emptyCosts, type Rates } from "@/lib/costs";
import { emptyContent, inputOf, resultOf as resultFor, withTestUniversity } from "@/lib/estimate";
import { TEST_DATA, content, cost, fromRecords, paid, scholarship, withCosts, type Content } from "@/test/costs";

type Given = Parameters<typeof inputOf>[0];
const NOTHING = { universities: [], records: [] };
const RATES: Rates = { SEK: { perEuro: 11.5, date: "2026-12-30" }, RON: { perEuro: 5, date: "2026-12-30" } };
const input = (value: Content, data = NOTHING as typeof TEST_DATA, housing?: Content["housing"]) => inputOf(value as Given, data, RATES, housing);
const resultOf = (value: Content, data = NOTHING as typeof TEST_DATA, housing?: Content["housing"]) => resultFor(value as Given, data, RATES, housing);
const university = (n: number) => TEST_DATA.universities.find(({ id }) => id === `test-${n}`)!;
const record = (from: string, frequency = "year") => ({ name: "", from, cost: cost(frequency, { state: "record" }) });

describe("a new estimate", () => {
  it("is empty: on campus, 10 months, 2 semesters, and every cost unknown but the accommodation on the way", () => {
    expect(emptyContent()).toEqual(content());
    emptyContent().homes.campus.rent.amount = 5;
    expect(emptyContent(), "each one is new").toEqual(content());
  });
});

describe("what is given to the calculation", () => {
  it("has the years and the scholarship, also when there is none", () => {
    expect(input(content())).toMatchObject({ years: 3, scholarship: { amount: null, currency: "EUR", frequency: "month" } });
    expect(input(content({ years: 5, scholarship: scholarship(800, "semester", "RON") }))).toMatchObject({
      years: 5, scholarship: { amount: 800, currency: "RON", frequency: "semester" },
    });
  });

  it("has the stay, the rates, the currency of the totals and each typed cost", () => {
    const { stay, costs, rates, currency } = input(withCosts({
      rent: paid("month", 650, { months: 12 }), deposit: paid("once", 1000, { refundable: false }), food: cost("month", { state: "not_paid" }),
      transport: cost("semester"), tuition: paid("semester", 4000, { currency: "SEK" }), personal: paid("month", 0),
    }, { study_months: 9, semesters: 3, trips: 4, currency: "RON" }));
    expect(stay).toEqual({ housing: "campus", studyMonths: 9, semesters: 3, trips: 4 });
    expect(rates).toEqual(RATES);
    expect(currency).toBe("RON");
    const none = { low: 0, high: 0, currency: "EUR", months: null, refundable: null, records: [] };
    expect(costs).toMatchObject({
      rent: { ...none, state: "amount", low: 650, high: 650, frequency: "month", months: 12 },
      deposit: { ...none, state: "amount", low: 1000, high: 1000, frequency: "once", refundable: false },
      food: { ...none, state: "not_paid", frequency: "month" }, transport: { ...none, state: "unknown", frequency: "semester" },
      tuition: { ...none, state: "amount", low: 4000, high: 4000, currency: "SEK", frequency: "semester" },
      personal: { ...none, state: "amount", frequency: "month" }, insurance: { ...none, state: "unknown", frequency: "month" },
    });
  });

  it("takes the costs of the chosen way to live, or of another one", () => {
    const value = withCosts({ rent: paid("month", 300), personal: paid("month", 50) });
    value.homes.off_campus.rent = paid("month", 400);
    value.homes.home.food = paid("month", 90);
    expect(resultOf(value).month.low).toBe(350);
    expect(resultOf(value, NOTHING, "off_campus").month.low).toBe(450);
    expect(resultOf(value, NOTHING, "home").month.low).toBe(140);
    expect(input(value, NOTHING, "home").stay.housing).toBe("home");
  });

  it("is calculated in the currency of the totals, for each way to live", () => {
    const value = withCosts({ rent: paid("month", 300), personal: paid("month", 50, { currency: "RON" }) }, { currency: "RON" });
    value.homes.off_campus.rent = paid("month", 400);
    expect(resultOf(value).month.low).toBe(1550);
    expect(resultOf(value, NOTHING, "off_campus").month.low).toBe(2050);
    expect(resultFor(value as Given, NOTHING, {}).month).toMatchObject({ low: 50, withoutRate: ["rent"], unconverted: [{ currency: "EUR", low: 300, high: 300 }] });
  });

  it("names an extra after its place in the list, also when one before it is left out", () => {
    const { extras } = input(content({ extras: [record("gone"), { name: "Radio", from: "DE/broadcasting", cost: paid("month", 18.36) }] }));
    expect(extras).toEqual([{ id: "extra-1", cost: {
      state: "amount", low: 18.36, high: 18.36, currency: "EUR", frequency: "month", months: null, refundable: null, records: [],
    } }]);
  });
});

describe("a cost from a test university", () => {
  it("has the amount and the records of the test data", () => {
    const value = fromRecords("test-8");
    expect(input(value, TEST_DATA).costs.rent).toMatchObject({ state: "amount", low: 300, high: 360, months: 12, records: ["test-8/campus_rent"] });
    expect(resultOf(value, TEST_DATA).month).toMatchObject({ low: 500, high: 560, complete: true });
    expect(resultOf(fromRecords("test-6"), TEST_DATA, "off_campus").month).toMatchObject({ low: 620, high: 620 });
  });

  it("can be beside typed ones", () => {
    const value = fromRecords("test-1");
    value.homes.campus.rent = paid("month", 400);
    expect(resultOf(value, TEST_DATA).month.low).toBe(642); // 542 - 300 + 400
  });

  it("is also a special cost, which counts only when it was added", () => {
    const special = TEST_DATA.records.filter(({ item }) => item === "special").map(({ id }) => record(id));
    expect(special).toHaveLength(2);
    expect(resultOf(fromRecords("test-9"), TEST_DATA).month.low).toBe(700);
    const result = resultOf({ ...fromRecords("test-9"), extras: special }, TEST_DATA);
    expect([result.month.low, result.start.low, result.year.low]).toEqual([715, 2255, 8190]);
  });

  it.each<[string, Content]>([
    ["the test data is off", { ...fromRecords("test-1"), extras: [record("Test Country 2/special/fee")] }],
    ["its university is not there", fromRecords("test-99")],
    ["no university is chosen", { ...fromRecords("test-1"), test_university: null }],
  ])("is as in a new estimate when %s, and an extra is gone", (reason, value) => {
    const { costs, extras } = input(value, reason.includes("off") ? NOTHING : TEST_DATA);
    expect(costs).toEqual(emptyCosts());
    expect(Object.entries(costs).filter(([, { state }]) => state !== "unknown").map(([id, { state }]) => [id, state])).toEqual([["arrival_stay", "not_paid"]]);
    expect(extras).toEqual([]);
  });
});

describe("choosing a test university", () => {
  const typed = { name: "Gym", from: null, cost: paid("month", 20) };
  const currency = "RON";
  const kept = { years: 5, scholarship: scholarship(800, "semester", "SEK") };
  const before = withCosts({ rent: paid("month", 650), tuition: cost("semester", { state: "not_paid" }) }, {
    university: "Synthetic University", program: "Robotics", country: "DE", study_months: 12, semesters: 4, extras: [typed], currency, ...kept,
  });
  const choose = (value: Content, chosen: ReturnType<typeof university> | null) => withTestUniversity(value as Given, chosen) as Content;
  const costsIn = ({ homes, costs }: Content) => [...Object.values(homes), costs].flatMap((group) => Object.values(group));

  it("takes every cost from it and empties the place, but keeps typed extras, the years, the scholarship and the currency of the totals", () => {
    const after = choose(before, { ...university(3), study_months: 9, semesters: 3 });
    expect(after).toMatchObject({
      test_university: "test-3", study_months: 9, semesters: 3, university: "", program: "", country: null, extras: [typed], currency, housing: "campus", ...kept,
    });
    // No invented amount is in what is saved.
    expect(costsIn(after).map(({ state, amount }) => [state, amount])).toEqual(Array(23).fill(["record", null]));
    expect(before.university, "the old content is not changed").toBe("Synthetic University");
    expect(resultOf(after, TEST_DATA).start.low).toBe(5600); // 1100 and the gym, in lei
  });

  it("is undone in one step, which leaves only what the student typed", () => {
    const chosen = choose(before, university(9));
    chosen.homes.campus.food = paid("month", 150);
    chosen.extras = [record("Test Country 2/special/fee"), typed];
    const after = choose(chosen, null);
    expect(after.test_university).toBeNull();
    // The rest is as in a new estimate, so the accommodation on the way is not paid.
    const { homes, costs } = withCosts({ food: paid("month", 150) });
    expect(after.homes).toEqual(homes);
    expect(after.costs).toEqual(costs);
    expect(after.extras).toEqual([typed]);
    expect(after).toMatchObject({ currency, ...kept });
  });
});
