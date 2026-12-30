/**
 * The calculation of the cost calculator ("The calculation" in docs/decisions/0036-cost-calculator.md).
 * Every expected number is worked out by hand from the contract. All amounts and rates are invented.
 */
import { describe, expect, it } from "vitest";
import { calculate, COST_IDS, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Costs, Currency, Rates, Stay, Total } from "@/lib/costs";

const DEFAULTS: [CostId, Cost["frequency"]][] = [
  ["rent", "month"], ["utilities", "month"], ["deposit", "once"], ["food", "month"], ["transport", "month"], ["travel_home", "trip"],
  ["tuition", "year"], ["entry_fees", "once"], ["service_fees", "semester"], ["materials", "year"], ["insurance", "month"],
  ["official_costs", "year"], ["personal", "month"],
];
const IDS = DEFAULTS.map(([id]) => id);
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
const run = (some: Partial<Costs>, stay: Partial<Stay> = {}, rates: Rates = {}) => calculate({ ...STAY, ...stay }, only(some), rates);

interface Expected { missing?: CostId[]; withoutRate?: CostId[]; unconverted?: [Currency, number, number][] }
function expectTotal(total: Total | null, low: number | null, high = low, { missing = [], withoutRate = [], unconverted = [] }: Expected = {}) {
  expect(total).not.toBeNull();
  const near = (value: number | null) => (value === null ? null : expect.closeTo(value, 6));
  expect(total).toEqual({
    low: near(low), high: near(high), missing, withoutRate,
    unconverted: unconverted.map(([currency, from, to]) => ({ currency, low: near(from), high: near(to) })),
    complete: missing.length === 0 && withoutRate.length === 0,
  });
}

describe("the costs of a new estimate", () => {
  it("lists the costs in the order of the contract", () => {
    expect(COST_IDS).toEqual(IDS);
  });

  it("starts with every cost unknown, with its default frequency", () => {
    expect(emptyCosts()).toEqual(Object.fromEntries(DEFAULTS.map(([id, frequency]) => [id, { ...NOTHING, frequency }])));
  });

  it("gives new objects each time", () => {
    const first = emptyCosts();
    first.rent.low = 5;
    first.rent.records.push("changed");
    expect(emptyCosts().rent).toEqual(NOTHING);
    expect(first.food).toEqual(NOTHING);
  });

  it("has no total while everything is unknown, and names what is missing", () => {
    const result = calculate(STAY, emptyCosts(), {});
    expectTotal(result.month, null, null, { missing: [
      "rent", "utilities", "food", "transport", "travel_home", "service_fees", "materials", "insurance", "official_costs", "personal"] });
    expectTotal(result.start, null, null, { missing: IDS.filter((id) => id !== "tuition" && id !== "travel_home") });
    expectTotal(result.year, null, null, { missing: IDS.filter((id) => id !== "tuition" && id !== "deposit") });
    expectTotal(result.tuition, null, null, { missing: ["tuition"] });
    expectTotal(result.yearWithTuition, null, null, { missing: IDS.filter((id) => id !== "deposit") });
    expectTotal(result.deposit, null, null, { missing: ["deposit"] });
    expectTotal(result.yearIfDepositLost, null, null, { missing: IDS.filter((id) => id !== "tuition") });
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
    expectTotal(result.deposit, 1000);
    expectTotal(result.yearIfDepositLost, 9500, 9500, { missing });
    expectTotal(result.tuition, null, null, { missing: ["tuition"] });
    expectTotal(result.yearWithTuition, 8500, 8500, { missing: ["transport", "tuition"] });
  });

  it("is complete with a ticket of 50 per semester", () => {
    const result = run({ ...example, transport: amount(50, { frequency: "semester" }) });
    expectTotal(result.month, 860);
    expectTotal(result.start, 1900);
    expectTotal(result.year, 8600);
    expectTotal(result.yearIfDepositLost, 9600);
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

  it.each<[string, number, number | null]>([["a free trip", 0, null], ["no trips", 50, 0]])("%s is known", (_, price, trips) => {
    const result = run({ travel_home: amount(price, { frequency: "trip" }), rent: amount(300) }, { trips });
    expectTotal(result.month, 300);
    expectTotal(result.year, 3000);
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
    travel_home: amount(40, { frequency: "trip" }), food: amount(100),
  };

  it("counts everything on campus and off campus", () => {
    for (const housing of ["campus", "off_campus"] as const) {
      const result = run(away, { housing, trips: 5 });
      expectTotal(result.month, 470);
      expectTotal(result.start, 850);
      expectTotal(result.year, 5100); // 3000 + 500 + 400 + 1000 + 200
    }
  });

  it("does not count rent, utilities, the deposit or trips at home", () => {
    const result = run(away, { housing: "home", trips: 5 });
    expectTotal(result.month, 100);
    expectTotal(result.start, 100);
    expectTotal(result.year, 1000);
    expect(result.deposit).toBeNull();
    expect(result.yearIfDepositLost).toBeNull();
  });

  it("does not miss them at home, or need a rate for them", () => {
    const hidden = { rent: amount(300, { currency: "SEK" }), utilities: unknown(), deposit: unknown({ frequency: "once", refundable: false }),
      travel_home: unknown({ frequency: "trip" }) };
    const result = run({ ...hidden, food: amount(100) }, { housing: "home" });
    expectTotal(result.month, 100);
    expectTotal(result.start, 100);
    expectTotal(result.year, 1000);
    expect(result.deposit).toBeNull();
    expect(result.yearIfDepositLost).toBeNull();
  });
});

describe("the deposit", () => {
  const withDeposit = (deposit: Cost) => run({ rent: amount(300), deposit });
  const once = (details: Partial<Cost> = {}) => amount(500, { frequency: "once", ...details });

  it.each([true, null])("is outside the year when refundable is %s", (refundable) => {
    const result = withDeposit(once({ refundable }));
    expectTotal(result.month, 300);
    expectTotal(result.start, 800);
    expectTotal(result.year, 3000);
    expectTotal(result.yearWithTuition, 3000);
    expectTotal(result.deposit, 500);
    expectTotal(result.yearIfDepositLost, 3500);
  });

  it("is in the year when it is not refundable", () => {
    const result = withDeposit(once({ refundable: false }));
    expectTotal(result.start, 800);
    expectTotal(result.year, 3500);
    expectTotal(result.yearWithTuition, 3500);
    expectTotal(result.deposit, 500);
    expect(result.yearIfDepositLost).toBeNull();
  });

  it.each([true, null])("is missing before arrival when it is unknown and refundable is %s", (refundable) => {
    const result = withDeposit(unknown({ frequency: "once", refundable }));
    expectTotal(result.month, 300);
    expectTotal(result.start, 300, 300, { missing: ["deposit"] });
    expectTotal(result.year, 3000);
    expectTotal(result.deposit, null, null, { missing: ["deposit"] });
    expectTotal(result.yearIfDepositLost, 3000, 3000, { missing: ["deposit"] });
  });

  it("is also missing in the year when it is unknown and not refundable", () => {
    const result = withDeposit(unknown({ frequency: "once", refundable: false }));
    expectTotal(result.start, 300, 300, { missing: ["deposit"] });
    expectTotal(result.year, 3000, 3000, { missing: ["deposit"] });
    expect(result.yearIfDepositLost).toBeNull();
  });

  it.each<[string, Cost]>([
    ["not paid", unknown({ state: "not_paid", frequency: "once" })], ["a known 0", amount(0, { frequency: "once" })],
  ])("has no line of its own when it is %s", (_, deposit) => {
    const result = withDeposit(deposit);
    expectTotal(result.start, 300);
    expect(result.deposit).toBeNull();
    expect(result.yearIfDepositLost).toBeNull();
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
    expectTotal(result.deposit, 300, 400);
    expectTotal(result.yearIfDepositLost, 5900, 7220);
  });
});

describe("other currencies", () => {
  const rent = amount(4000, { high: 5000, currency: "SEK" });

  it("divides by the student's rate", () => {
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

  it("leaves out sums of 0", () => {
    expect(run({ food: amount(0, { currency: "SEK" }), rent: amount(300) }).month.unconverted).toEqual([]);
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
    expectTotal(without.deposit, null, null, { withoutRate: ["deposit"], unconverted: [["SEK", 900, 900]] });
    expectTotal(without.yearIfDepositLost, 3000, 3000, { withoutRate: ["deposit"], unconverted: [["SEK", 900, 900]] });
    expectTotal(without.tuition, null, null, { withoutRate: ["tuition"], unconverted: [["SEK", 2000, 2000]] });
    expectTotal(without.yearWithTuition, 3000, 3000, { withoutRate: ["tuition"], unconverted: [["SEK", 2000, 2000]] });
    const converted = run(costs, {}, { SEK: rate(10) });
    expectTotal(converted.start, 390);
    expectTotal(converted.yearIfDepositLost, 3090);
    expectTotal(converted.yearWithTuition, 3200);
  });
});

it("does not change what it is given", () => {
  const costs = only({ rent: amount(4000, { currency: "SEK" }), food: unknown() });
  const rates: Rates = { SEK: rate(10) };
  const before = structuredClone({ costs, rates });
  calculate(STAY, costs, rates);
  expect({ costs, rates }).toEqual(before);
});
