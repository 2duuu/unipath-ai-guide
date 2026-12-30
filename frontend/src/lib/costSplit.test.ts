/**
 * What the year is made of ("The split" in docs/decisions/0036-cost-calculator.md).
 * Every expected number is worked out by hand from the contract. All amounts and rates are invented.
 */
import { describe, expect, it } from "vitest";
import { calculate, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Costs, Currency, Extra, Rates, Stay } from "@/lib/costs";
import { splitOf } from "@/lib/costSplit";

const STAY: Stay = { housing: "campus", studyMonths: 10, semesters: 2, trips: null };
const amount = (low: number, details: Partial<Cost> = {}): Cost =>
  ({ state: "amount", low, high: low, currency: "EUR", frequency: "month", months: null, refundable: null, records: [], ...details });
const yearly = (low: number, details: Partial<Cost> = {}) => amount(low, { frequency: "year", ...details });
const once = (low: number, details: Partial<Cost> = {}) => amount(low, { frequency: "once", ...details });
/** These costs; the student does not pay any other. */
const only = (some: Partial<Costs>): Costs => {
  const costs = emptyCosts();
  for (const id of Object.keys(costs) as CostId[]) costs[id] = some[id] ?? { ...costs[id], state: "not_paid" };
  return costs;
};
const run = (some: Partial<Costs>, stay: Partial<Stay> = {}, rates: Rates = {}, extras: Extra[] = [], currency?: Currency) =>
  splitOf({ ...STAY, ...stay }, only(some), rates, extras, currency);
type Groups = ReturnType<typeof splitOf>;
const shares = (groups: Groups) => Object.fromEntries(groups.map(({ id, share }) => [id, share]));
const totals = (groups: Groups) => Object.fromEntries(groups.map(({ id, total }) => [id, total.low]));
const costsOf = (groups: Groups, group: string) => groups.find(({ id }) => id === group)!.costs;
const NONE = { home: null, food: null, transport: null, university: null, other: null };

const KNOWN = {
  rent: amount(300), deposit: once(300, { refundable: true }), food: amount(200), transport: amount(20), entry_fees: once(100),
  service_fees: amount(30, { frequency: "semester" }), insurance: yearly(60), materials: yearly(100), tuition: yearly(2000),
};

describe("the groups", () => {
  it("are the five of the page with their costs, for the year with tuition", () => {
    const groups = run(KNOWN);
    expect(groups.map(({ id, costs }) => [id, costs.map((each) => each.id)])).toEqual([
      ["home", ["rent", "utilities"]], ["food", ["food"]], ["transport", ["transport", "arrival_travel", "arrival_stay", "travel_home"]],
      ["university", ["tuition", "entry_fees", "service_fees", "materials"]], ["other", ["insurance", "official_costs", "personal"]],
    ]);
    expect(totals(groups)).toEqual({ home: 3000, food: 2000, transport: 200, university: 2260, other: 60 });
    expect(costsOf(groups, "university").map(({ total }) => total.low)).toEqual([2000, 100, 60, 100]);
  });

  it("have no home, no trip there and no travel home for a student who lives at home", () => {
    const groups = run(KNOWN, { housing: "home" });
    expect(groups.map(({ id }) => id)).toEqual(["food", "transport", "university", "other"]);
    expect(costsOf(groups, "transport").map(({ id }) => id)).toEqual(["transport"]);
    expect(shares(groups)).toEqual({ food: 44, transport: 5, university: 50, other: 1 }); // of 4,520: 44.25, 4.42, 50, 1.33
  });

  it("have the trip there with the transport", () => {
    const groups = run({ rent: amount(300), food: amount(200), arrival_travel: once(220), arrival_stay: once(90) });
    expect(costsOf(groups, "transport").map(({ total }) => total.low)).toEqual([0, 220, 90, 0]);
    expect(totals(groups)).toEqual({ home: 3000, food: 2000, transport: 310, university: 0, other: 0 });
    expect(shares(groups)).toEqual({ home: 56, food: 38, transport: 6, university: 0, other: 0 }); // of 5,310: 56.50, 37.66, 5.84
  });

  it("have the extras after the other costs", () => {
    const groups = run({ personal: amount(40) }, {}, {}, [{ id: "extra-0", cost: amount(15) }, { id: "extra-1", cost: once(50) }]);
    expect(costsOf(groups, "other").map(({ id, total }) => [id, total.low])).toEqual([
      ["insurance", 0], ["official_costs", 0], ["personal", 400], ["extra-0", 150], ["extra-1", 50],
    ]);
    expect(totals(groups).other).toBe(600);
  });

  it.each(["deposit", "university_deposit"] as const)("list the %s only if it is not paid back", (id) => {
    const group = id === "deposit" ? "home" : "university";
    for (const refundable of [true, null]) {
      const groups = run({ food: amount(100), [id]: once(500, { refundable }) });
      expect(costsOf(groups, group).map((each) => each.id)).not.toContain(id);
      expect(shares(groups)).toEqual({ home: 0, food: 100, transport: 0, university: 0, other: 0 });
    }
    const groups = run({ food: amount(100), [id]: once(500, { refundable: false }) });
    expect(costsOf(groups, group).find((each) => each.id === id)!.total).toMatchObject({ low: 500, high: 500, complete: true });
    expect(shares(groups)).toEqual({ home: 0, food: 67, transport: 0, university: 0, other: 0, [group]: 33 });
  });
});

describe("the shares", () => {
  it("add up to 100, with the largest remainders rounded up", () => {
    // Of 7,520: 39.89, 26.60, 2.66, 30.05 and 0.80. Rounding each one would give 101.
    expect(shares(run(KNOWN))).toEqual({ home: 40, food: 26, transport: 3, university: 30, other: 1 });
  });

  it("give the point that is left to the earlier group when equal", () => {
    expect(shares(run({ food: amount(10), transport: amount(10), personal: amount(10) }))).toEqual({ home: 0, food: 34, transport: 33, university: 0, other: 33 });
  });

  it("can be 0 for an amount above 0", () => {
    const groups = run({ rent: amount(1000), materials: yearly(1) });
    expect(shares(groups)).toEqual({ home: 100, food: 0, transport: 0, university: 0, other: 0 });
    expect(totals(groups).university).toBe(1);
  });

  it("use the middle of a range", () => {
    const groups = run({ rent: amount(300, { high: 360, months: 12 }), food: amount(200) });
    expect(groups[0].total).toMatchObject({ low: 3600, high: 4320 });
    expect(shares(groups)).toMatchObject({ home: 66, food: 34 }); // 3,960 of 5,960
  });

  it("cover only what is known", () => {
    const groups = splitOf(STAY, { ...emptyCosts(), rent: amount(300), food: amount(100), tuition: yearly(0) }, {});
    expect(shares(groups)).toEqual({ ...NONE, home: 75, food: 25 });
    expect(groups[0].total).toMatchObject({ low: 3000, missing: ["utilities"], complete: false });
    expect(groups[3].total).toMatchObject({ low: null, high: null, missing: ["entry_fees", "service_fees", "materials"] });
  });

  it("cover an amount in another currency only with its rate", () => {
    const some = { rent: amount(300), food: amount(1000, { currency: "SEK" }) };
    const without = run(some);
    expect(shares(without)).toEqual({ home: 100, food: null, transport: 0, university: 0, other: 0 });
    expect(without[1].total).toMatchObject({ low: null, withoutRate: ["food"], unconverted: [{ currency: "SEK", low: 10_000, high: 10_000 }] });
    expect(shares(run(some, {}, { SEK: { perEuro: 10, date: "2026-12-30" } }))).toMatchObject({ home: 75, food: 25 });
  });

  it("are the same in another currency, with the amounts in it", () => {
    const some = { rent: amount(300), food: amount(500, { currency: "RON" }), personal: amount(1000, { currency: "SEK" }) };
    const RON = { perEuro: 5, date: "2026-12-30" };
    const groups = run(some, {}, { RON, SEK: { perEuro: 10, date: "2026-12-30" } }, [], "RON");
    expect(totals(groups)).toEqual({ home: 15_000, food: 5000, transport: 0, university: 0, other: 5000 });
    expect(shares(groups)).toEqual({ home: 60, food: 20, transport: 0, university: 0, other: 20 });
    // Without a rate, only what is already in it is known.
    const without = run(some, {}, {}, [], "RON");
    expect(shares(without)).toEqual({ home: null, food: 100, transport: 0, university: 0, other: null });
    expect(without[0].total).toMatchObject({ low: null, withoutRate: ["rent"], unconverted: [{ currency: "EUR", low: 3000, high: 3000 }] });
  });

  it("are not known for any group when nothing is known or everything is 0", () => {
    expect(shares(splitOf(STAY, emptyCosts(), {}))).toEqual(NONE);
    expect(shares(run({}))).toEqual(NONE);
    expect(shares(run({ rent: amount(0), tuition: yearly(0) }))).toEqual(NONE);
  });
});

describe("another period", () => {
  /** The contract's example: 400 and 200 a month, a trip there of 100, and a tuition of 1,000 a year. */
  const some = { rent: amount(400), food: amount(200), arrival_travel: once(100), tuition: yearly(1000) };
  const split = (...period: [Parameters<typeof splitOf>[5]?, number?]) => splitOf(STAY, only(some), {}, [], "EUR", ...period);

  it.each([
    ["month", [400, 200, 0, 100, 0], [57, 29, 0, 14, 0]], ["semester", [2000, 1000, 0, 500, 0], [57, 29, 0, 14, 0]],
    ["year", [4000, 2000, 100, 1000, 0], [56, 28, 2, 14, 0]], ["degree", [12_000, 6000, 100, 3000, 0], [57, 28, 1, 14, 0]],
  ] as const)("is split in the same way: %s", (period, amounts, percentages) => {
    const groups = split(period, 3);
    groups.forEach(({ total }, index) => expect(total.low).toBeCloseTo(amounts[index], 6));
    expect(groups.map(({ share }) => share)).toEqual(percentages);
  });

  it("is the year when none is given, and one year when their number is not", () => {
    expect(split()).toEqual(split("year"));
    expect(totals(split("degree"))).toEqual(totals(split("year")));
  });
});

it("adds up to the year with tuition, whatever is in it", () => {
  const stay = { ...STAY, trips: 3 };
  const costs: Costs = {
    ...only({
      rent: amount(300, { high: 360, months: 12 }), deposit: once(500, { refundable: false }), food: amount(2000, { currency: "SEK" }), travel_home: amount(80, { frequency: "trip" }),
      university_deposit: once(900, { refundable: true }), insurance: amount(50, { currency: "GBP" }),
    }),
    tuition: emptyCosts().tuition,
  };
  const rates: Rates = { SEK: { perEuro: 10, date: "2026-12-30" } };
  const extras: Extra[] = [{ id: "extra-0", cost: amount(7) }, { id: "extra-1", cost: { ...amount(0), state: "unknown" } }];
  const year = calculate(stay, costs, rates, extras).yearWithTuition;
  expect(year).toMatchObject({ low: 6410, high: 7130, missing: ["tuition", "extra-1"], withoutRate: ["insurance"] }); // 3600 + 500 + 2000 + 240 + 70
  const groups = splitOf(stay, costs, rates, extras);
  for (const parts of [groups, groups.flatMap((group) => group.costs)]) {
    const sum = (end: "low" | "high") => parts.reduce((total, part) => total + (part.total[end] ?? 0), 0);
    expect([sum("low"), sum("high")]).toEqual([year.low, year.high]);
    expect(parts.flatMap(({ total }) => total.missing)).toEqual(year.missing);
    expect(parts.flatMap(({ total }) => total.withoutRate)).toEqual(year.withoutRate);
    expect(parts.flatMap(({ total }) => total.unconverted)).toEqual(year.unconverted);
  }
});
