/**
 * What studying costs in a month, a semester, a year or the whole degree, and what is left after a scholarship
 * ("The period and the scholarship" in docs/decisions/0036-cost-calculator.md).
 * Every expected number is worked out by hand from the contract. All amounts and rates are invented.
 */
import { describe, expect, it } from "vitest";
import { PERIODS, costFor, type Period, type PeriodCost, type PeriodInput } from "@/lib/costPeriod";
import { calculate, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Costs, Extra, Rates, Stay, Total } from "@/lib/costs";

const STAY: Stay = { housing: "campus", studyMonths: 10, semesters: 2, trips: null };
const amount = (low: number, details: Partial<Cost> = {}): Cost =>
  ({ state: "amount", low, high: low, currency: "EUR", frequency: "month", months: null, refundable: null, records: [], ...details });
const once = (low: number, details: Partial<Cost> = {}) => amount(low, { frequency: "once", ...details });
const yearly = (low: number, details: Partial<Cost> = {}) => amount(low, { frequency: "year", ...details });
const unknown = (details: Partial<Cost> = {}) => amount(0, { state: "unknown", ...details });
/** These costs; the student does not pay any other. */
const only = (some: Partial<Costs>): Costs => {
  const costs = emptyCosts();
  for (const id of Object.keys(costs) as CostId[]) costs[id] = some[id] ?? { ...costs[id], state: "not_paid" };
  return costs;
};
const receives = (each: number | null, frequency: PeriodInput["scholarship"]["frequency"] = "month", currency: PeriodInput["currency"] = "EUR") =>
  ({ amount: each, currency, frequency });
const input = (some: Partial<Costs>, more: Partial<Omit<PeriodInput, "stay">> & { stay?: Partial<Stay> } = {}): PeriodInput =>
  ({ costs: only(some), rates: {}, extras: [], currency: "EUR", years: 3, scholarship: receives(null), ...more, stay: { ...STAY, ...more.stay } });
/** For each period, in their order. */
const each = <T>(given: PeriodInput, read: (cost: PeriodCost) => T) => PERIODS.map((period) => read(costFor(period, given)));

const near = (value: number | null) => (value === null ? null : expect.closeTo(value, 6));
const known = (low: number, high = low): Total => ({ low: near(low)!, high: near(high)!, missing: [], withoutRate: [], unconverted: [], complete: true });
const lacking = (low: number | null, missing: string[], high = low): Total => ({ ...known(0), low: near(low), high: near(high), missing, complete: false });
const SEK = { perEuro: 10, date: "2026-12-30" }, RON = { perEuro: 5, date: "2026-12-30" };

/** The contract's example. */
const EXAMPLE = { rent: amount(400), food: amount(200), tuition: yearly(1000), arrival_travel: once(100) };

it("has the four periods in their order", () => {
  expect(PERIODS).toEqual(["month", "semester", "year", "degree"]);
});

it.each<[Period, number, number, number, number]>([
  ["month", 600, 100, 150, 550], ["semester", 3000, 500, 750, 2750], ["year", 6100, 1000, 1500, 5600], ["degree", 18_100, 3000, 4500, 16_600],
])("gives the contract's example for: %s", (period, living, tuition, scholarship, toPay) => {
  expect(costFor(period, input(EXAMPLE, { scholarship: receives(150) }))).toEqual({
    living: known(living), tuition: known(tuition), together: known(living + tuition), scholarship: near(scholarship), toPay: known(toPay), ifDepositsLost: null,
  });
});

describe("how often a cost is paid", () => {
  it.each<[Cost["frequency"], number[]]>([
    ["month", [120, 600, 1200, 4800]], ["semester", [24, 120, 240, 960]], ["year", [12, 60, 120, 480]], ["trip", [36, 180, 360, 1440]], ["once", [0, 0, 120, 120]],
  ])("%s, with 3 trips a year and 4 years", (frequency, amounts) => {
    const given = input({}, { stay: { trips: 3 }, years: 4, extras: [{ id: "extra-0", cost: amount(120, { frequency }) }] });
    expect(each(given, ({ living }) => living)).toEqual(amounts.map((value) => known(value)));
    expect(each(given, ({ tuition }) => tuition.low)).toEqual([0, 0, 0, 0]);
  });

  it("counts the months of rent that are paid, not those of study", () => {
    expect(each(input({ rent: amount(300, { high: 360, months: 12 }), food: amount(200) }), ({ living }) => living))
      .toEqual([known(500, 560), known(2800, 3160), known(5600, 6320), known(16_800, 18_960)]);
  });

  it("follows the number of semesters and of years", () => {
    const given = input({ rent: amount(300), tuition: amount(500, { frequency: "semester" }) }, { stay: { studyMonths: 9, semesters: 3 }, years: 1 });
    expect(each(given, ({ living }) => living.low)).toEqual([300, 900, 2700, 2700].map(near));
    expect(each(given, ({ tuition }) => tuition.low)).toEqual([500 / 3, 500, 1500, 1500].map(near)); // not rounded
  });
});

it("is for the year what calculate gives, whatever is in it", () => {
  const extras: Extra[] = [{ id: "extra-0", cost: amount(7) }, { id: "extra-1", cost: unknown() }];
  const given = input({
    rent: amount(300, { high: 360, months: 12 }), deposit: once(500, { refundable: false }), food: amount(2000, { currency: "SEK" }), travel_home: amount(80, { frequency: "trip" }),
    university_deposit: once(900), insurance: amount(50, { currency: "GBP" }), tuition: unknown({ frequency: "year" }),
  }, { stay: { trips: 3 }, rates: { SEK }, extras });
  const result = calculate(given.stay, given.costs, given.rates, extras);
  const { living, tuition, together, toPay, ifDepositsLost } = costFor("year", given);
  expect({ living, tuition, together, toPay }).toEqual({ living: result.year, tuition: result.tuition, together: result.yearWithTuition, toPay: result.yearWithTuition });
  expect(ifDepositsLost).toEqual({ ...result.yearWithTuition, low: near(7310), high: near(8030) }); // 6410 and 7130, and 900
});

describe("a deposit", () => {
  it("is in the year and the degree once, and only if it is not paid back", () => {
    const given = input({ rent: amount(100), deposit: once(1000), university_deposit: once(500, { refundable: false }) });
    expect(each(given, ({ living }) => living.low)).toEqual([100, 500, 1500, 3500].map(near));
    expect(each(given, ({ ifDepositsLost }) => ifDepositsLost)).toEqual([null, null, known(2500), known(4500)]);
  });

  it("has no total of its own when both are surely lost, or not paid at home", () => {
    expect(each(input({ rent: amount(100), deposit: once(1000, { refundable: false }) }), ({ ifDepositsLost }) => ifDepositsLost)).toEqual([null, null, null, null]);
    expect(each(input({ food: amount(100), deposit: once(1000) }, { stay: { housing: "home" } }), ({ ifDepositsLost }) => ifDepositsLost)).toEqual([null, null, null, null]);
  });

  it("that is lost is paid after the scholarship too", () => {
    const lost = (value: number) => each(input({ ...EXAMPLE, deposit: once(800) }, { scholarship: receives(value) }), ({ ifDepositsLost }) => ifDepositsLost);
    expect(lost(150)).toEqual([null, null, known(6400), known(17_400)]);
    // 7,100 and 800 less 7,500: the scholarship also covers a part of the deposit.
    expect(lost(750)).toEqual([null, null, known(400), known(0)]);
  });
});

describe("what is not known", () => {
  it("is missing only in the periods that it belongs to", () => {
    const given = input({ rent: amount(300), entry_fees: unknown({ frequency: "once" }), travel_home: amount(80, { frequency: "trip" }), tuition: unknown({ frequency: "year" }) });
    const lists = (missing: (cost: PeriodCost) => string[]) => each(given, missing);
    expect(lists(({ living }) => living.missing)).toEqual([["travel_home"], ["travel_home"], ["travel_home", "entry_fees"], ["travel_home", "entry_fees"]]);
    expect(lists(({ tuition }) => tuition.missing)).toEqual(Array(4).fill(["tuition"]));
    expect(costFor("semester", given)).toMatchObject({ together: lacking(1500, ["travel_home", "tuition"]), toPay: lacking(1500, ["travel_home", "tuition"]) });
    expect(costFor("month", given).tuition).toEqual(lacking(null, ["tuition"]));
  });

  it("is never at least 0", () => {
    for (const { living, together, toPay } of each(input({ rent: unknown(), food: amount(0) }), (cost) => cost)) {
      for (const total of [living, together, toPay]) expect(total).toEqual(lacking(null, ["rent"]));
    }
    expect(each(input({ rent: amount(0) }), ({ together }) => together), "a known 0 is a total").toEqual(Array(4).fill(known(0)));
  });

  it("is apart in its own currency, for each period, when there is no rate", () => {
    const given = input({ rent: amount(300), food: amount(1000, { currency: "SEK" }), arrival_travel: once(500, { currency: "SEK" }) });
    expect(each(given, ({ living }) => [living.low, living.withoutRate, living.unconverted[0]?.low])).toEqual([
      [300, ["food"], 1000], [1500, ["food"], 5000], [3000, ["food", "arrival_travel"], 10_500], [9000, ["food", "arrival_travel"], 30_500],
    ]);
    expect(each({ ...given, rates: { SEK } }, ({ living }) => living)).toEqual([known(400), known(2000), known(4050), known(12_050)]);
  });
});

describe("the scholarship", () => {
  const RENT = { rent: amount(1000, { months: 12 }) }; // 12 months of rent, but 10 of study
  it.each<[PeriodInput["scholarship"]["frequency"], number[]]>([
    ["month", [100, 500, 1000, 3000]], ["semester", [20, 100, 200, 600]], ["year", [10, 50, 100, 300]], ["once", [0, 0, 100, 100]],
  ])("paid per %s counts like a payment", (frequency, amounts) => {
    const given = input(RENT, { scholarship: receives(100, frequency) });
    expect(each(given, ({ scholarship }) => scholarship)).toEqual(amounts.map(near));
    expect(each(given, ({ toPay }) => toPay)).toEqual([1000, 6000, 12_000, 36_000].map((together, index) => known(together - amounts[index])));
    expect(costFor("year", given).together, "before it").toEqual(known(12_000));
  });

  it("is taken from both ends, and never leaves less than 0", () => {
    const range = { rent: amount(300, { high: 360 }), food: amount(200) };
    const toPay = (value: number) => costFor("month", input(range, { scholarship: receives(value) })).toPay;
    expect(toPay(100)).toEqual(known(400, 460));
    expect(toPay(530)).toEqual(known(0, 30));
    expect(toPay(600), "everything is known, so 0 is a total").toEqual(known(0));
  });

  it.each([600, 500])("of %d leaves no 'at least 0' while something is missing", (value) => {
    const cost = costFor("month", input({ rent: amount(300), food: amount(200), transport: unknown() }, { scholarship: receives(value) }));
    expect(cost).toMatchObject({ together: lacking(500, ["transport"]), scholarship: value, toPay: lacking(null, ["transport"]) });
  });

  it("that is exactly what is known leaves nothing, also with cents", () => {
    // In floating point, 0.1 + 0.2 is a little more than 0.3.
    const given = input({ rent: amount(0.1), food: amount(0.2), transport: unknown() }, { scholarship: receives(0.3) });
    expect(costFor("month", given).toPay).toEqual(lacking(null, ["transport"]));
  });

  it("is converted, and without a rate it is not taken off", () => {
    const some = { rent: amount(400), deposit: once(1000, { refundable: true }) };
    const inLei = receives(500, "month", "RON");
    expect(costFor("month", input(some, { scholarship: inLei, rates: { RON } }))).toMatchObject({ scholarship: near(100), toPay: known(300) });
    expect(costFor("month", input(some, { scholarship: receives(100), rates: { RON }, currency: "RON" }))).toMatchObject({ scholarship: near(500), toPay: known(1500) });
    for (const period of PERIODS) expect(costFor(period, input(some, { scholarship: inLei }))).toMatchObject({ scholarship: null, toPay: null, together: { complete: true } });
    // In the currency of the totals it needs no rate.
    expect(costFor("month", input({ rent: amount(800, { currency: "RON" }) }, { scholarship: inLei, currency: "RON" }))).toMatchObject({ scholarship: 500, toPay: known(300) });
  });

  it.each([0, null])("of %j is none, and needs no rate", (value) => {
    const rates: Rates = {};
    for (const { together, scholarship, toPay } of each(input(EXAMPLE, { scholarship: receives(value, "month", "SEK"), rates }), (cost) => cost)) {
      expect(scholarship).toBe(0);
      expect(toPay).toEqual(together);
    }
  });
});
