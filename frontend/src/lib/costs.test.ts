/**
 * The calculation of the cost calculator ("The calculation" in docs/decisions/0036-cost-calculator.md).
 * Every expected number is worked out by hand from the contract. All amounts and rates are invented.
 */
import { describe, expect, it } from "vitest";
import { calculate, COST_IDS, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Costs, Currency, Extra, Rates, Result, Stay, Total } from "@/lib/costs";

const DEFAULTS: [CostId, Cost["frequency"]][] = [
  ["rent", "month"], ["utilities", "month"], ["deposit", "once"], ["food", "month"], ["transport", "month"],
  ["arrival_travel", "once"], ["arrival_stay", "once"], ["travel_home", "trip"], ["tuition", "year"], ["university_deposit", "once"], ["entry_fees", "once"], ["service_fees", "semester"], ["materials", "year"],
  ["insurance", "month"], ["official_costs", "year"], ["personal", "month"],
];
const IDS = DEFAULTS.map(([id]) => id);
const DEPOSITS: CostId[] = ["deposit", "university_deposit"];
const STAY: Stay = { housing: "campus", studyMonths: 10, semesters: 2, trips: null };
const NOTHING: Cost = { state: "unknown", low: 0, high: 0, currency: "EUR", frequency: "month", months: null, refundable: null, records: [] };

/** An amount per month in euros, unless the details say something else. */
const amount = (low: number, details: Partial<Cost> = {}): Cost => ({ ...NOTHING, state: "amount", low, high: low, ...details });
const unknown = (details: Partial<Cost> = {}): Cost => ({ ...NOTHING, ...details });
/** These costs; the student does not pay any other. */
const only = (some: Partial<Costs>): Costs => ({
  ...(Object.fromEntries(DEFAULTS.map(([id, frequency]) => [id, { ...NOTHING, state: "not_paid", frequency }])) as Costs), ...some,
});
const rate = (perEuro: number) => ({ perEuro, date: "2026-12-30" });
const extra = (id: string, cost: Cost): Extra => ({ id, cost });
const run = (some: Partial<Costs>, stay: Partial<Stay> = {}, rates: Rates = {}, extras: Extra[] = [], currency?: Currency) =>
  calculate({ ...STAY, ...stay }, only(some), rates, extras, currency);

interface Expected { missing?: string[]; withoutRate?: string[]; unconverted?: [Currency, number, number][] }
function expectTotal(total: Total | null, low: number | null, high = low, { missing = [], withoutRate = [], unconverted = [] }: Expected = {}) {
  expect(total).not.toBeNull();
  const near = (value: number | null) => (value === null ? null : expect.closeTo(value, 6));
  expect(total).toEqual({
    low: near(low), high: near(high), missing, withoutRate,
    unconverted: unconverted.map(([currency, from, to]) => ({ currency, low: near(from), high: near(to) })),
    complete: missing.length === 0 && withoutRate.length === 0,
  });
}

/** The deposits with a line of their own, in this order. */
function expectDeposits(result: Result, ...expected: [Result["deposits"][number]["id"], number | null, number?, Expected?][]) {
  expect(result.deposits.map(({ id }) => id)).toEqual(expected.map(([id]) => id));
  expected.forEach(([, low, high, details], index) => expectTotal(result.deposits[index].total, low, high ?? low, details));
}

describe("the costs of a new estimate", () => {
  it("lists the costs in the order of the contract", () => {
    expect(COST_IDS).toEqual(IDS);
  });

  it("starts with every cost unknown but the accommodation on the way, with its default frequency", () => {
    expect(emptyCosts()).toEqual({
      ...Object.fromEntries(DEFAULTS.map(([id, frequency]) => [id, { ...NOTHING, frequency }])),
      arrival_stay: { ...NOTHING, state: "not_paid", frequency: "once" },
    });
  });

  it("gives new objects each time", () => {
    const first = emptyCosts();
    first.rent.low = 5;
    first.rent.records.push("changed");
    expect(emptyCosts().rent).toEqual(NOTHING);
    expect(first.food).toEqual(NOTHING);
  });

  it("has no total while nothing is known, and names what is missing", () => {
    const IDS = DEFAULTS.map(([id]) => id).filter((id) => id !== "arrival_stay"); // it starts as not paid
    const result = calculate(STAY, emptyCosts(), {});
    expectTotal(result.month, null, null, { missing: [
      "rent", "utilities", "food", "transport", "travel_home", "service_fees", "materials", "insurance", "official_costs", "personal"] });
    expectTotal(result.start, null, null, { missing: IDS.filter((id) => id !== "tuition" && id !== "travel_home") });
    expectTotal(result.year, null, null, { missing: IDS.filter((id) => id !== "tuition" && !DEPOSITS.includes(id)) });
    expectTotal(result.tuition, null, null, { missing: ["tuition"] });
    expectTotal(result.yearWithTuition, null, null, { missing: IDS.filter((id) => !DEPOSITS.includes(id)) });
    expectDeposits(result, ["deposit", null, null, { missing: ["deposit"] }], ["university_deposit", null, null, { missing: ["university_deposit"] }]);
    expectTotal(result.yearIfDepositsLost, null, null, { missing: IDS.filter((id) => id !== "tuition") });
  });
});

describe("the owner's example", () => {
  const example = {
    deposit: amount(1000, { frequency: "once" }), rent: amount(650), food: amount(200),
    transport: unknown({ frequency: "semester" }), tuition: unknown({ frequency: "year" }),
  };

  it("says at least while the ticket is unknown", () => {
    const result = run(example);
    const missing: CostId[] = ["transport"];
    expectTotal(result.month, 850, 850, { missing });
    expectTotal(result.start, 1850, 1850, { missing });
    expectTotal(result.year, 8500, 8500, { missing });
    expectDeposits(result, ["deposit", 1000]);
    expectTotal(result.yearIfDepositsLost, 9500, 9500, { missing });
    expectTotal(result.tuition, null, null, { missing: ["tuition"] });
    expectTotal(result.yearWithTuition, 8500, 8500, { missing: ["transport", "tuition"] });
  });

  it("is complete with a ticket of 50 per semester", () => {
    const result = run({ ...example, transport: amount(50, { frequency: "semester" }) });
    expectTotal(result.month, 860);
    expectTotal(result.start, 1900);
    expectTotal(result.year, 8600);
    expectTotal(result.yearIfDepositsLost, 9600);
    expectTotal(result.yearWithTuition, 8600, 8600, { missing: ["tuition"] });
  });
});

describe("how often a cost is paid", () => {
  // One payment of 120, with 10 months, 2 semesters and 3 trips: month, before arrival, year.
  it.each<[CostId, Cost["frequency"], number, number, number]>([
    ["rent", "month", 120, 120, 1200],
    ["utilities", "month", 120, 120, 1200],
    ["food", "month", 120, 120, 1200],
    ["transport", "month", 120, 120, 1200],
    ["transport", "semester", 24, 120, 240],
    ["transport", "year", 12, 120, 120],
    ["travel_home", "trip", 36, 0, 360],
    ["arrival_travel", "once", 0, 120, 120],
    ["arrival_stay", "once", 0, 120, 120],
    ["entry_fees", "once", 0, 120, 120],
    ["service_fees", "semester", 24, 120, 240],
    ["service_fees", "year", 12, 120, 120],
    ["materials", "year", 12, 120, 120],
    ["materials", "semester", 24, 120, 240],
    ["insurance", "month", 120, 120, 1200],
    ["insurance", "year", 12, 120, 120],
    ["official_costs", "year", 12, 120, 120],
    ["official_costs", "month", 120, 120, 1200],
    ["official_costs", "once", 0, 120, 120],
    ["personal", "month", 120, 120, 1200],
  ])("%s, per %s", (id, frequency, month, start, year) => {
    const result = run({ [id]: amount(120, { frequency }) }, { trips: 3 });
    expectTotal(result.month, month);
    expectTotal(result.start, start);
    expectTotal(result.year, year);
    expectTotal(result.tuition, 0);
    expectTotal(result.yearWithTuition, year);
  });

  it.each<[Cost["frequency"], number]>([["year", 2000], ["semester", 4000]])("tuition per %s is only in its own totals", (frequency, tuition) => {
    const result = run({ rent: amount(300), tuition: amount(2000, { frequency }) });
    expectTotal(result.month, 300);
    expectTotal(result.start, 300);
    expectTotal(result.year, 3000);
    expectTotal(result.tuition, tuition);
    expectTotal(result.yearWithTuition, 3000 + tuition);
  });

  it("follows the months and semesters of the student", () => {
    const result = run({
      transport: amount(120, { frequency: "semester" }), travel_home: amount(50, { frequency: "trip" }), materials: amount(100, { frequency: "year" }),
    }, { studyMonths: 9, semesters: 3, trips: 2 });
    expectTotal(result.month, 62.222222222); // 40 + 11.11 + 11.11
    expectTotal(result.start, 220);
    expectTotal(result.year, 560); // 360 + 100 + 100
  });

  it.each<[CostId, number, number]>([["rent", 12, 3600], ["rent", 9, 2700], ["food", 12, 3600], ["food", 8, 2400]])(
    "%s billed for %i months changes the year only", (id, months, year) => {
      const result = run({ [id]: amount(300, { months }) });
      expectTotal(result.month, 300);
      expectTotal(result.start, 300);
      expectTotal(result.year, year);
    });

  it("does not round", () => {
    const result = run({ materials: amount(100, { frequency: "year" }), food: amount(10.55) }, { studyMonths: 9 });
    expectTotal(result.month, 21.661111111);
    expectTotal(result.year, 194.95);
  });
});

describe("unknown costs", () => {
  // The totals that miss it: month, before arrival, year.
  it.each<[CostId, Cost["frequency"], boolean, boolean, boolean]>([
    ["rent", "month", true, true, true],
    ["transport", "semester", true, true, true],
    ["materials", "year", true, true, true],
    ["travel_home", "trip", true, false, true],
    ["arrival_travel", "once", false, true, true],
    ["arrival_stay", "once", false, true, true],
    ["entry_fees", "once", false, true, true],
    ["official_costs", "once", false, true, true],
    ["tuition", "year", false, false, false],
  ])("%s, per %s, is missing only where it would count", (id, frequency, month, start, year) => {
    const result = run({ personal: amount(100), [id]: unknown({ frequency }) }, { trips: 2 });
    expectTotal(result.month, 100, 100, { missing: month ? [id] : [] });
    expectTotal(result.start, 100, 100, { missing: start ? [id] : [] });
    expectTotal(result.year, 1000, 1000, { missing: year ? [id] : [] });
    expectTotal(result.yearWithTuition, 1000, 1000, { missing: year || id === "tuition" ? [id] : [] });
  });

  it("lists them in the order of the costs, whatever the order of the input", () => {
    const costs = only({ personal: unknown(), entry_fees: unknown({ frequency: "once" }), tuition: unknown({ frequency: "year" }), rent: unknown() });
    const reversed = Object.fromEntries(Object.entries(costs).reverse()) as Costs;
    const result = calculate(STAY, reversed, {});
    expectTotal(result.yearWithTuition, null, null, { missing: ["rent", "tuition", "entry_fees", "personal"] });
  });

  it("does not miss a cost that is not paid, or a typed 0", () => {
    const result = run({ food: amount(0), utilities: amount(0), rent: amount(300) });
    expectTotal(result.month, 300);
    expectTotal(result.start, 300);
    expectTotal(result.year, 3000);
  });

  it("misses the number of trips, but not before arrival", () => {
    const result = run({ travel_home: amount(50, { frequency: "trip" }), rent: amount(300) });
    expectTotal(result.month, 300, 300, { missing: ["travel_home"] });
    expectTotal(result.start, 300);
    expectTotal(result.year, 3000, 3000, { missing: ["travel_home"] });
  });

  it.each<[string, Cost, number | null]>([
    ["a free trip", amount(0, { frequency: "trip" }), null], ["no trips", amount(50, { frequency: "trip" }), 0],
    ["no trips, with an unknown price", unknown({ frequency: "trip" }), 0],
    ["no trips, with a price in a currency without a rate", amount(50, { currency: "SEK", frequency: "trip" }), 0],
  ])("%s: nothing is missing, for the way home and for an extra", (_, cost, trips) => {
    for (const result of [run({ travel_home: cost, rent: amount(300) }, { trips }), run({ rent: amount(300) }, { trips }, {}, [extra("fee", cost)])]) {
      expectTotal(result.month, 300);
      expectTotal(result.start, 300);
      expectTotal(result.year, 3000);
      expectTotal(result.yearWithTuition, 3000);
    }
  });
});

describe("never at least 0", () => {
  it("has no number when only zeros are known", () => {
    const result = run({ rent: unknown(), food: amount(0) });
    for (const total of [result.month, result.start, result.year, result.yearWithTuition]) expectTotal(total, null, null, { missing: ["rent"] });
  });

  it("is a known 0 when nothing is missing", () => {
    const result = run({ food: amount(0) });
    for (const total of [result.month, result.start, result.year, result.tuition, result.yearWithTuition]) expectTotal(total, 0);
  });

  it("shows a range whose high end is above 0", () => {
    expectTotal(run({ rent: unknown(), food: amount(0, { high: 50 }) }).month, 0, 50, { missing: ["rent"] });
  });

  it("still adds the known part of the year with tuition", () => {
    const result = run({ rent: unknown(), tuition: amount(2000, { frequency: "year" }) });
    expectTotal(result.year, null, null, { missing: ["rent"] });
    expectTotal(result.yearWithTuition, 2000, 2000, { missing: ["rent"] });
  });
});

describe("where the student lives", () => {
  const away = {
    rent: amount(300), utilities: amount(50), deposit: amount(400, { frequency: "once", refundable: false }),
    arrival_travel: amount(120, { frequency: "once" }), arrival_stay: amount(90, { frequency: "once" }), travel_home: amount(40, { frequency: "trip" }), food: amount(100),
  };

  it("counts everything on campus and off campus", () => {
    for (const housing of ["campus", "off_campus"] as const) {
      const result = run(away, { housing, trips: 5 });
      expectTotal(result.month, 470);
      expectTotal(result.start, 1060); // 300 + 50 + 400 + 120 + 90 + 100
      expectTotal(result.year, 5310); // 3000 + 500 + 400 + 120 + 90 + 200 + 1000
    }
  });

  it("does not count rent, utilities, the housing deposit, the trip there or trips at home", () => {
    const result = run(away, { housing: "home", trips: 5 });
    expectTotal(result.month, 100);
    expectTotal(result.start, 100);
    expectTotal(result.year, 1000);
    expectDeposits(result);
    expect(result.yearIfDepositsLost).toBeNull();
  });

  it("does not miss them at home, or need a rate for them", () => {
    const hidden = { rent: amount(300, { currency: "SEK" }), utilities: unknown(), deposit: unknown({ frequency: "once", refundable: false }),
      arrival_travel: unknown({ frequency: "once" }), arrival_stay: amount(90, { currency: "SEK", frequency: "once" }), travel_home: unknown({ frequency: "trip" }) };
    const result = run({ ...hidden, food: amount(100) }, { housing: "home" });
    expectTotal(result.month, 100);
    expectTotal(result.start, 100);
    expectTotal(result.year, 1000);
    expectDeposits(result);
    expect(result.yearIfDepositsLost).toBeNull();
  });
});

describe("the deposit for housing", () => {
  const withDeposit = (deposit: Cost) => run({ rent: amount(300), deposit });
  const once = (details: Partial<Cost> = {}) => amount(500, { frequency: "once", ...details });

  it.each([true, null])("is outside the year when refundable is %s", (refundable) => {
    const result = withDeposit(once({ refundable }));
    expectTotal(result.month, 300);
    expectTotal(result.start, 800);
    expectTotal(result.year, 3000);
    expectTotal(result.yearWithTuition, 3000);
    expectDeposits(result, ["deposit", 500]);
    expectTotal(result.yearIfDepositsLost, 3500);
  });

  it("is in the year when it is not refundable", () => {
    const result = withDeposit(once({ refundable: false }));
    expectTotal(result.start, 800);
    expectTotal(result.year, 3500);
    expectTotal(result.yearWithTuition, 3500);
    expectDeposits(result, ["deposit", 500]);
    expect(result.yearIfDepositsLost).toBeNull();
  });

  it.each([true, null])("is missing before arrival when it is unknown and refundable is %s", (refundable) => {
    const result = withDeposit(unknown({ frequency: "once", refundable }));
    expectTotal(result.month, 300);
    expectTotal(result.start, 300, 300, { missing: ["deposit"] });
    expectTotal(result.year, 3000);
    expectDeposits(result, ["deposit", null, null, { missing: ["deposit"] }]);
    expectTotal(result.yearIfDepositsLost, 3000, 3000, { missing: ["deposit"] });
  });

  it("is also missing in the year when it is unknown and not refundable", () => {
    const result = withDeposit(unknown({ frequency: "once", refundable: false }));
    expectTotal(result.start, 300, 300, { missing: ["deposit"] });
    expectTotal(result.year, 3000, 3000, { missing: ["deposit"] });
    expectDeposits(result, ["deposit", null, null, { missing: ["deposit"] }]);
    expect(result.yearIfDepositsLost).toBeNull();
  });

  it.each<[string, Cost]>([
    ["not paid", unknown({ state: "not_paid", frequency: "once" })], ["a known 0", amount(0, { frequency: "once" })],
  ])("has no line of its own when it is %s", (_, deposit) => {
    const result = withDeposit(deposit);
    expectTotal(result.start, 300);
    expectDeposits(result);
    expect(result.yearIfDepositsLost).toBeNull();
  });
});

describe("two deposits", () => {
  const housing = (refundable: boolean | null) => amount(500, { frequency: "once", refundable });
  const university = (refundable: boolean | null) => amount(1000, { frequency: "once", refundable });

  // Rent is 300 a month. The year, and the year if the deposits are lost.
  it.each<[boolean | null, boolean | null, number, number | null]>([
    [true, true, 3000, 4500], [null, null, 3000, 4500], [true, false, 4000, 4500], [null, false, 4000, 4500],
    [false, true, 3500, 4500], [false, null, 3500, 4500], [false, false, 4500, null],
  ])("housing refundable %s and university refundable %s", (first, second, year, lost) => {
    const result = run({ rent: amount(300), deposit: housing(first), university_deposit: university(second) });
    expectTotal(result.month, 300);
    expectTotal(result.start, 1800);
    expectTotal(result.year, year);
    expectTotal(result.yearWithTuition, year);
    expectDeposits(result, ["deposit", 500], ["university_deposit", 1000]);
    if (lost === null) expect(result.yearIfDepositsLost).toBeNull();
    else expectTotal(result.yearIfDepositsLost, lost);
  });

  it("can have only the one of the university", () => {
    const result = run({ rent: amount(300), university_deposit: university(true) });
    expectTotal(result.start, 1300);
    expectTotal(result.year, 3000);
    expectDeposits(result, ["university_deposit", 1000]);
    expectTotal(result.yearIfDepositsLost, 4000);
  });

  it("counts the one of the university at home, but not the one for housing", () => {
    const refundable = run({ food: amount(100), deposit: housing(true), university_deposit: university(true) }, { housing: "home" });
    expectTotal(refundable.start, 1100);
    expectTotal(refundable.year, 1000);
    expectDeposits(refundable, ["university_deposit", 1000]);
    expectTotal(refundable.yearIfDepositsLost, 2000);
    const kept = run({ food: amount(100), deposit: housing(true), university_deposit: university(false) }, { housing: "home" });
    expectTotal(kept.year, 2000);
    expectDeposits(kept, ["university_deposit", 1000]);
    expect(kept.yearIfDepositsLost).toBeNull();
  });

  it("misses an unknown one only where it belongs", () => {
    const missing = ["university_deposit"];
    const result = run({ rent: amount(300), deposit: housing(true), university_deposit: unknown({ frequency: "once" }) });
    expectTotal(result.month, 300);
    expectTotal(result.start, 800, 800, { missing });
    expectTotal(result.year, 3000);
    expectDeposits(result, ["deposit", 500], ["university_deposit", null, null, { missing }]);
    expectTotal(result.yearIfDepositsLost, 3500, 3500, { missing });
    const kept = run({ rent: amount(300), deposit: housing(true), university_deposit: unknown({ frequency: "once", refundable: false }) });
    expectTotal(kept.year, 3000, 3000, { missing });
    expectTotal(kept.yearIfDepositsLost, 3500, 3500, { missing });
  });

  it("keeps the order of the costs when a lost deposit is missing among others", () => {
    const result = run({ rent: unknown(), deposit: unknown({ frequency: "once" }), food: unknown(), university_deposit: university(true) });
    expectTotal(result.yearIfDepositsLost, 1000, 1000, { missing: ["rent", "deposit", "food"] });
  });

  it("can be in different currencies", () => {
    const result = run({ rent: amount(300), deposit: housing(true), university_deposit: amount(900, { currency: "SEK", frequency: "once" }) });
    const apart: Expected = { withoutRate: ["university_deposit"], unconverted: [["SEK", 900, 900]] };
    expectTotal(result.start, 800, 800, apart);
    expectTotal(result.year, 3000);
    expectDeposits(result, ["deposit", 500], ["university_deposit", null, null, apart]);
    expectTotal(result.yearIfDepositsLost, 3500, 3500, apart);
  });
});

describe("extras", () => {
  const rent = { rent: amount(300) };

  // One payment of 120, with 10 months, 2 semesters and 3 trips: month, before arrival, year.
  const PAID: [Cost["frequency"], number, number, number][] = [
    ["once", 0, 120, 120], ["month", 120, 120, 1200], ["semester", 24, 120, 240], ["year", 12, 120, 120], ["trip", 36, 0, 360],
  ];
  it.each(PAID)("counts one per %s, also at home", (frequency, month, start, year) => {
    for (const housing of ["campus", "off_campus", "home"] as const) {
      const result = run({}, { housing, trips: 3 }, {}, [extra("fee", amount(120, { frequency }))]);
      expectTotal(result.month, month);
      expectTotal(result.start, start);
      expectTotal(result.year, year);
      expectTotal(result.tuition, 0);
      expectTotal(result.yearWithTuition, year);
      expectDeposits(result);
      expect(result.yearIfDepositsLost).toBeNull();
    }
  });

  it("adds several, with their ranges, to the costs and to the year if a deposit is lost", () => {
    const result = run({ ...rent, deposit: amount(500, { frequency: "once" }), tuition: amount(1000, { frequency: "year" }) }, {}, {},
      [extra("a", amount(15, { high: 20 })), extra("b", amount(40, { frequency: "once" }))]);
    expectTotal(result.month, 315, 320);
    expectTotal(result.start, 855, 860);
    expectTotal(result.year, 3190, 3240);
    expectTotal(result.yearWithTuition, 4190, 4240);
    expectTotal(result.yearIfDepositsLost, 3690, 3740);
  });

  // The totals that miss it: month, before arrival, year.
  it.each<[Cost["frequency"], boolean, boolean, boolean]>([
    ["once", false, true, true], ["month", true, true, true], ["semester", true, true, true], ["year", true, true, true], ["trip", true, false, true],
  ])("names an unknown one per %s where it would count, also at home", (frequency, month, start, year) => {
    for (const housing of ["campus", "home"] as const) {
      const result = run({ personal: amount(100) }, { housing, trips: 3 }, {}, [extra("fee", unknown({ frequency }))]);
      expectTotal(result.month, 100, 100, { missing: month ? ["fee"] : [] });
      expectTotal(result.start, 100, 100, { missing: start ? ["fee"] : [] });
      expectTotal(result.year, 1000, 1000, { missing: year ? ["fee"] : [] });
      expectTotal(result.yearWithTuition, 1000, 1000, { missing: year ? ["fee"] : [] });
      expectTotal(result.tuition, 0);
    }
  });

  it.each<[string, Cost]>([
    ["in euros", amount(50, { frequency: "trip" })], ["in a currency without a rate", amount(50, { currency: "SEK", frequency: "trip" })],
  ])("misses the number of trips of one per trip, but not before arrival: %s", (_, cost) => {
    for (const housing of ["campus", "home"] as const) {
      const result = run({ personal: amount(100) }, { housing }, {}, [extra("fee", cost)]);
      expectTotal(result.month, 100, 100, { missing: ["fee"] });
      expectTotal(result.start, 100);
      expectTotal(result.year, 1000, 1000, { missing: ["fee"] });
    }
  });

  it("has no number when only an unknown one is there", () => {
    expectTotal(run({}, {}, {}, [extra("fee", unknown())]).month, null, null, { missing: ["fee"] });
  });

  it("does not miss one that is not paid, or a known 0 without a rate", () => {
    const result = run(rent, {}, {}, [extra("a", unknown({ state: "not_paid" })), extra("b", amount(0, { currency: "SEK" }))]);
    expectTotal(result.month, 300);
    expectTotal(result.start, 300);
    expectTotal(result.year, 3000);
  });

  it("keeps one without a rate apart, and converts it with a rate", () => {
    const extras = [extra("fee", amount(50, { currency: "SEK" }))];
    const costs = { rent: amount(300), food: amount(100, { currency: "SEK" }) };
    const without = run(costs, {}, {}, extras);
    const withoutRate = ["food", "fee"];
    expectTotal(without.month, 300, 300, { withoutRate, unconverted: [["SEK", 150, 150]] });
    expectTotal(without.year, 3000, 3000, { withoutRate, unconverted: [["SEK", 1500, 1500]] });
    const converted = run(costs, {}, { SEK: rate(10) }, extras);
    expectTotal(converted.month, 315);
    expectTotal(converted.year, 3150);
  });

  it("lists them after the costs, in their own order", () => {
    const kronor = (value: number) => amount(value, { currency: "SEK" });
    const result = run({ personal: unknown(), rent: unknown(), insurance: kronor(1) }, {}, {}, [
      extra("z", unknown()), extra("y", kronor(2)), extra("a", unknown()), extra("b", kronor(4)),
    ]);
    expectTotal(result.month, null, null, { missing: ["rent", "personal", "z", "a"], withoutRate: ["insurance", "y", "b"], unconverted: [["SEK", 7, 7]] });
  });
});

describe("ranges", () => {
  it("adds the low ends and the high ends separately", () => {
    const result = run({
      rent: amount(300, { high: 360, months: 12 }), food: amount(200, { high: 250 }), deposit: amount(300, { high: 400, frequency: "once" }),
      tuition: amount(1000, { high: 1500, frequency: "semester" }),
    });
    expectTotal(result.month, 500, 610);
    expectTotal(result.start, 800, 1010);
    expectTotal(result.year, 5600, 6820);
    expectTotal(result.tuition, 2000, 3000);
    expectTotal(result.yearWithTuition, 7600, 9820);
    expectDeposits(result, ["deposit", 300, 400]);
    expectTotal(result.yearIfDepositsLost, 5900, 7220);
  });
});

describe("other currencies", () => {
  const rent = amount(4000, { high: 5000, currency: "SEK" });

  it("divides by the rate", () => {
    const result = run({ rent, food: amount(200) }, {}, { SEK: rate(10) });
    expectTotal(result.month, 600, 700);
    expectTotal(result.start, 600, 700);
    expectTotal(result.year, 6000, 7000);
  });

  it("uses the rate of each currency, also below 1", () => {
    const result = run({ rent: amount(400, { currency: "GBP" }), food: amount(500, { currency: "RON" }) }, {}, { GBP: rate(0.8), RON: rate(5) });
    expectTotal(result.month, 600);
  });

  it("needs no rate for euros, and ignores one", () => {
    expectTotal(run({ food: amount(200) }, {}, { EUR: rate(2) }).month, 200);
  });

  it.each<[string, Rates]>([
    ["no rate", {}], ["a rate of 0", { SEK: rate(0) }], ["a rate below 0", { SEK: rate(-10) }], ["a rate that is no number", { SEK: rate(NaN) }],
    ["another currency's rate", { DKK: rate(7) }],
  ])("keeps the amount apart with %s", (_, rates) => {
    const result = run({ rent, food: amount(200) }, {}, rates);
    const withoutRate: CostId[] = ["rent"];
    expectTotal(result.month, 200, 200, { withoutRate, unconverted: [["SEK", 4000, 5000]] });
    expectTotal(result.start, 200, 200, { withoutRate, unconverted: [["SEK", 4000, 5000]] });
    expectTotal(result.year, 2000, 2000, { withoutRate, unconverted: [["SEK", 40000, 50000]] });
    expectTotal(result.tuition, 0);
  });

  it("has no total in euros when nothing can be converted", () => {
    expectTotal(run({ rent }).month, null, null, { withoutRate: ["rent"], unconverted: [["SEK", 4000, 5000]] });
  });

  it("counts an amount that is not converted by its frequency", () => {
    const result = run({ transport: amount(75, { currency: "SEK", frequency: "semester" }), entry_fees: amount(90, { currency: "SEK", frequency: "once" }) });
    expectTotal(result.month, null, null, { withoutRate: ["transport"], unconverted: [["SEK", 15, 15]] });
    expectTotal(result.start, null, null, { withoutRate: ["transport", "entry_fees"], unconverted: [["SEK", 165, 165]] });
    expectTotal(result.year, null, null, { withoutRate: ["transport", "entry_fees"], unconverted: [["SEK", 240, 240]] });
  });

  it("adds up each currency, in the order of the currencies", () => {
    const result = run({
      rent: amount(100, { currency: "SEK" }), utilities: amount(20, { currency: "GBP" }), food: amount(30, { currency: "RON" }),
      transport: amount(7, { currency: "SEK" }), personal: amount(5),
    });
    expectTotal(result.month, 5, 5, {
      withoutRate: ["rent", "utilities", "food", "transport"], unconverted: [["RON", 30, 30], ["GBP", 20, 20], ["SEK", 107, 107]],
    });
  });

  it("needs no rate for a known 0", () => {
    const zero = (frequency: Cost["frequency"]) => amount(0, { currency: "SEK", frequency });
    const result = run({ food: zero("month"), tuition: zero("year"), university_deposit: zero("once"), rent: amount(300) });
    expectTotal(result.month, 300);
    expectTotal(result.start, 300);
    expectTotal(result.year, 3000);
    expectTotal(result.tuition, 0);
    expectTotal(result.yearWithTuition, 3000);
    expectDeposits(result);
  });

  it("leaves a known 0 out of the costs without a rate", () => {
    expectTotal(run({ rent, food: amount(0, { currency: "SEK" }) }).month, null, null, { withoutRate: ["rent"], unconverted: [["SEK", 4000, 5000]] });
  });

  it("keeps missing costs and missing rates apart", () => {
    const result = run({ rent, food: unknown(), personal: amount(50) });
    expectTotal(result.month, 50, 50, { missing: ["food"], withoutRate: ["rent"], unconverted: [["SEK", 4000, 5000]] });
  });

  it("applies to tuition and the deposit too", () => {
    const costs = {
      rent: amount(300), deposit: amount(900, { currency: "SEK", frequency: "once" }), tuition: amount(2000, { currency: "SEK", frequency: "year" }),
    };
    const without = run(costs);
    expectTotal(without.year, 3000);
    expectDeposits(without, ["deposit", null, null, { withoutRate: ["deposit"], unconverted: [["SEK", 900, 900]] }]);
    expectTotal(without.yearIfDepositsLost, 3000, 3000, { withoutRate: ["deposit"], unconverted: [["SEK", 900, 900]] });
    expectTotal(without.tuition, null, null, { withoutRate: ["tuition"], unconverted: [["SEK", 2000, 2000]] });
    expectTotal(without.yearWithTuition, 3000, 3000, { withoutRate: ["tuition"], unconverted: [["SEK", 2000, 2000]] });
    const converted = run(costs, {}, { SEK: rate(10) });
    expectTotal(converted.start, 390);
    expectTotal(converted.yearIfDepositsLost, 3090);
    expectTotal(converted.yearWithTuition, 3200);
  });
});

describe("the currency of the totals", () => {
  const RATES: Rates = { RON: rate(5), SEK: rate(10), HUF: rate(400) };
  const mixed = { rent: amount(300, { high: 360 }), food: amount(1000, { currency: "SEK" }), personal: amount(50, { currency: "RON" }) };

  it("converts from euros, and from one other currency to another", () => {
    const result = run({
      ...mixed, deposit: amount(200, { frequency: "once" }), tuition: amount(4000, { currency: "SEK", frequency: "year" }),
    }, {}, RATES, [extra("fee", amount(4000, { currency: "HUF", frequency: "once" }))], "RON");
    expectTotal(result.month, 2050, 2350); // 1500 to 1800, 500 and 50
    expectTotal(result.start, 3100, 3400); // and 1000 and 50
    expectTotal(result.year, 20550, 23550);
    expectTotal(result.tuition, 2000);
    expectTotal(result.yearWithTuition, 22550, 25550);
    expectDeposits(result, ["deposit", 1000]);
    expectTotal(result.yearIfDepositsLost, 21550, 24550);
  });

  it("is the euro when none is given", () => {
    expect(run(mixed, {}, RATES)).toEqual(run(mixed, {}, RATES, [], "EUR"));
    expectTotal(run(mixed, {}, RATES).month, 410, 470);
  });

  it("needs no rate for an amount that is already in it, and does not change it", () => {
    const some = { rent: amount(0.1, { currency: "SEK" }) };
    for (const rates of [{}, { SEK: rate(3) }, { SEK: rate(0) }]) {
      const { month } = run(some, {}, rates, [], "SEK");
      expect([month.low, month.high, month.complete]).toEqual([0.1, 0.1, true]);
    }
  });

  it.each<[string, Rates, string[], [Currency, number, number][]]>([
    ["its own rate", { SEK: rate(10) }, ["rent", "food"], [["EUR", 300, 360], ["SEK", 1000, 1000]]],
    ["a rate above 0", { SEK: rate(10), RON: rate(0) }, ["rent", "food"], [["EUR", 300, 360], ["SEK", 1000, 1000]]],
    ["the rate of an amount", { RON: rate(5) }, ["food"], [["SEK", 1000, 1000]]],
  ])("keeps an amount apart, in its own currency, without %s", (_, rates, withoutRate, unconverted) => {
    const low = 50 + (withoutRate.includes("rent") ? 0 : 1500);
    const high = 50 + (withoutRate.includes("rent") ? 0 : 1800);
    expectTotal(run(mixed, {}, rates, [], "RON").month, low, high, { withoutRate, unconverted });
  });

  it("needs no rate for a known 0", () => {
    expectTotal(run({ rent: amount(0), food: amount(0, { currency: "SEK" }), personal: amount(50, { currency: "RON" }) }, {}, {}, [], "RON").month, 50);
  });
});

it("does not change what it is given", () => {
  const costs = only({ rent: amount(4000, { currency: "SEK" }), food: unknown() });
  const rates: Rates = { SEK: rate(10) };
  const extras = [extra("b", amount(15, { currency: "SEK" })), extra("a", unknown())];
  const before = structuredClone({ costs, rates, extras });
  calculate(STAY, costs, rates, extras);
  expect({ costs, rates, extras }).toEqual(before);
});
