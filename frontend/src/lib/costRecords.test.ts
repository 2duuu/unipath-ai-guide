/**
 * Filling an estimate from cost records ("From records to costs" in docs/decisions/0036-cost-calculator.md),
 * and the 8 test universities from the file to the totals. All amounts are invented; the expected ones are worked out by hand.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { costsFrom } from "@/lib/costRecords";
import { calculate, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Currency, Housing, Rates, Total } from "@/lib/costs";

type University = Parameters<typeof costsFrom>[0];
type CostRecord = Parameters<typeof costsFrom>[1][number];

const UNIVERSITY: University = { id: "own", name_en: "Synthetic One", name_ro: "Sintetica Unu", city: "Testville", study_months: 10, semesters: 2 };

/** A record of the university, 100 euros per month unless the details say something else. */
function record(item: CostRecord["item"], details: Partial<CostRecord> = {}): CostRecord {
  const base: CostRecord = {
    id: "", scope: "university", scope_id: "own", item, variant: null, amount_min: 100, amount_max: 100, currency: "EUR", frequency: "month",
    months_billed: null, applies_to: null, compulsory: null, refundable: null, includes: null, basis: "invented", source_url: null, excerpt: null,
    retrieved_at: null, academic_year: null, status: "found", ...details,
  };
  return { ...base, id: `${base.scope_id}/${item}` };
}
const NO_AMOUNT = { amount_min: null, amount_max: null, currency: null, frequency: null } as const;
const notPublished = (item: CostRecord["item"], details: Partial<CostRecord> = {}) => record(item, { ...NO_AMOUNT, status: "not_published", ...details });
const ZERO = { amount_min: 0, amount_max: 0 };

const fill = (records: CostRecord[], housing: Housing = "campus") => costsFrom(UNIVERSITY, records, housing);
const filled = (low: number, records: string[], details: Partial<Cost> = {}): Cost => ({
  state: "amount", low, high: low, currency: "EUR", frequency: "month", months: null, refundable: null, records, ...details,
});

describe("one record for one cost", () => {
  it("leaves everything unknown without records", () => {
    for (const housing of ["campus", "off_campus", "home"] as const) expect(fill([], housing)).toEqual(emptyCosts());
  });

  it.each<[CostId, CostRecord["item"], Cost["frequency"]]>([
    ["transport", "transport_ticket", "semester"], ["tuition", "tuition", "semester"], ["materials", "materials", "year"],
    ["travel_home", "travel_home", "trip"], ["personal", "personal", "month"], ["insurance", "health_insurance", "year"],
  ])("fills %s from %s, as it is written there", (id, item, frequency) => {
    const costs = fill([record(item, { amount_min: 80, amount_max: 95, currency: "SEK", frequency })]);
    expect(costs).toEqual({ ...emptyCosts(), [id]: filled(80, [`own/${item}`], { high: 95, currency: "SEK", frequency }) });
  });

  it.each(["not_published", "not_searched"] as const)("keeps a cost unknown when its record is %s", (status) => {
    expect(fill([record("tuition", { ...NO_AMOUNT, status })])).toEqual(emptyCosts());
  });

  it("keeps a known 0", () => {
    expect(fill([record("personal", ZERO)]).personal).toEqual(filled(0, ["own/personal"]));
  });

  it("uses the university's own records and those of its city, and no others", () => {
    const costs = fill([
      record("transport_ticket", { scope: "city", scope_id: "Testville" }),
      record("food", { scope: "city", scope_id: "Elsewhere" }),
      record("tuition", { scope_id: "other", frequency: "year" }),
      record("personal", { scope: "city", scope_id: "own" }),
      record("materials", { scope: "university", scope_id: "Testville", frequency: "year" }),
    ]);
    expect(costs).toEqual({ ...emptyCosts(), transport: filled(100, ["Testville/transport_ticket"]) });
  });
});

describe("rent, utilities and deposit", () => {
  const records = [
    record("campus_rent", { amount_min: 300, amount_max: 360, months_billed: 12, includes: ["utilities", "internet"] }),
    record("campus_deposit", { amount_min: 500, amount_max: 500, frequency: "once", refundable: false }),
    record("private_rent", { amount_min: 400, amount_max: 400, months_billed: 11, includes: ["internet"] }),
    record("private_deposit", { amount_min: 700, amount_max: 700, frequency: "once", refundable: true }),
  ];

  it("takes those of the campus on campus", () => {
    const costs = fill(records, "campus");
    expect(costs.rent).toEqual(filled(300, ["own/campus_rent"], { high: 360, months: 12 }));
    expect(costs.deposit).toEqual(filled(500, ["own/campus_deposit"], { frequency: "once", refundable: false }));
    expect(costs.utilities).toEqual({ ...emptyCosts().utilities, state: "not_paid", records: ["own/campus_rent"] });
  });

  it("takes the private ones off campus", () => {
    const costs = fill(records, "off_campus");
    expect(costs.rent).toEqual(filled(400, ["own/private_rent"], { months: 11 }));
    expect(costs.deposit).toEqual(filled(700, ["own/private_deposit"], { frequency: "once", refundable: true }));
    expect(costs.utilities).toEqual(emptyCosts().utilities);
  });

  it("never uses the price of the other housing", () => {
    expect(fill(records.slice(2), "campus")).toEqual(emptyCosts());
    expect(fill(records.slice(0, 2), "off_campus")).toEqual(emptyCosts());
  });

  it("keeps it unknown whether the deposit is paid back when that is not stated", () => {
    expect(fill([record("campus_deposit", { frequency: "once" })]).deposit).toEqual(filled(100, ["own/campus_deposit"], { frequency: "once" }));
  });

  it.each<[string, CostRecord]>([
    ["not stated", record("campus_rent")], ["not included", record("campus_rent", { includes: [] })],
    ["only internet included", record("campus_rent", { includes: ["internet"] })],
    ["included in a rent that is not published", notPublished("campus_rent", { includes: ["utilities"] })],
  ])("does not know the utilities: %s", (_, rent) => {
    expect(fill([rent]).utilities).toEqual(emptyCosts().utilities);
  });
});

describe("food or meal plan", () => {
  const food = record("food", { amount_min: 220, amount_max: 220 });
  const plan = (details: Partial<CostRecord> = {}) => record("meal_plan", { amount_min: 180, amount_max: 180, compulsory: true, months_billed: 9, ...details });

  it("is the compulsory meal plan on campus", () => {
    expect(fill([food, plan()]).food).toEqual(filled(180, ["own/meal_plan"], { months: 9 }));
    expect(fill([plan()]).food).toEqual(filled(180, ["own/meal_plan"], { months: 9 }));
  });

  it.each<[string, CostRecord]>([
    ["not compulsory", plan({ compulsory: false })], ["not stated to be compulsory", plan({ compulsory: null })], ["free of charge", plan(ZERO)],
    ["not published", notPublished("meal_plan", { compulsory: true })],
  ])("is food when the meal plan is %s", (_, mealPlan) => {
    expect(fill([mealPlan, food]).food).toEqual(filled(220, ["own/food"]));
    expect(fill([mealPlan]).food).toEqual(emptyCosts().food);
  });

  it("is food off campus", () => {
    expect(fill([plan(), food], "off_campus").food).toEqual(filled(220, ["own/food"]));
  });

  it("takes the months from the food record", () => {
    expect(fill([record("food", { months_billed: 12 })]).food).toEqual(filled(100, ["own/food"], { months: 12 }));
  });
});

describe("a cost made of several records", () => {
  const once = (item: CostRecord["item"], amount: number, details: Partial<CostRecord> = {}) =>
    record(item, { amount_min: amount, amount_max: amount, frequency: "once", ...details });

  it("adds them, and lists them in the order of the contract", () => {
    const costs = fill([
      once("enrolment_fee", 100), once("application_fee", 20, { amount_max: 30 }),
      record("service_fee", { amount_min: 10, amount_max: 10, frequency: "year" }), record("student_union_fee", { amount_min: 30, amount_max: 30, frequency: "year" }),
      once("residence_permit_fee", 3), once("visa_fee", 2), once("local_tax", 1),
    ]);
    expect(costs).toEqual({
      ...emptyCosts(),
      entry_fees: filled(120, ["own/application_fee", "own/enrolment_fee"], { high: 130, frequency: "once" }),
      service_fees: filled(40, ["own/student_union_fee", "own/service_fee"], { frequency: "year" }),
      official_costs: filled(6, ["own/local_tax", "own/visa_fee", "own/residence_permit_fee"], { frequency: "once" }),
    });
  });

  it.each<[string, CostRecord[]]>([
    ["one is not there", [once("local_tax", 1), once("visa_fee", 2)]],
    ["one is not published", [once("local_tax", 1), once("visa_fee", 2), notPublished("residence_permit_fee")]],
    ["one is not published and the others are 0", [once("local_tax", 0), once("visa_fee", 0), notPublished("residence_permit_fee")]],
    ["the currencies differ", [once("local_tax", 1), once("visa_fee", 2, { currency: "RON" }), once("residence_permit_fee", 3)]],
    ["the frequencies differ", [once("local_tax", 1), once("visa_fee", 2), once("residence_permit_fee", 3, { frequency: "year" })]],
  ])("is unknown when %s", (_, records) => {
    expect(fill(records)).toEqual(emptyCosts());
  });

  it("leaves out a 0, whatever its currency and frequency", () => {
    const costs = fill([record("student_union_fee", { amount_min: 30, amount_max: 30, frequency: "semester" }), once("service_fee", 0, { currency: "RON" })]);
    expect(costs.service_fees).toMatchObject({ state: "amount", low: 30, high: 30, currency: "EUR", frequency: "semester" });
  });

  it("is a known 0 when all are 0, with the default frequency in euros", () => {
    const costs = fill([
      record("student_union_fee", { ...ZERO, currency: "RON", frequency: "year" }), record("service_fee", { ...ZERO, currency: "RON", frequency: "year" }),
    ]);
    expect(costs.service_fees).toMatchObject({ state: "amount", low: 0, high: 0, currency: "EUR", frequency: "semester" });
  });
});

describe("at home", () => {
  it("does not fill what is not counted, or food", () => {
    const costs = fill([
      record("campus_rent", { includes: ["utilities"] }), record("campus_deposit", { frequency: "once" }),
      record("private_rent", { includes: ["utilities"] }), record("private_deposit", { frequency: "once" }),
      record("meal_plan", { compulsory: true }), record("food"), record("travel_home", { frequency: "trip" }), record("transport_ticket"),
    ], "home");
    expect(costs).toEqual({ ...emptyCosts(), transport: filled(100, ["own/transport_ticket"]) });
  });
});

// --- The 8 test universities, from the shipped file to the totals ---

interface Shown { low: number | null; high?: number; missing?: CostId[]; withoutRate?: CostId[]; unconverted?: [Currency, number][] }
interface Row { month: Shown; start: Shown; year: Shown; withTuition: Shown; deposit: Shown | null; lost: Shown | null }

function resultOf(number: number, housing: Housing, rates: Rates) {
  const file = path.resolve(__dirname, "../../../backend/data/sample_costs.json");
  const { universities, records }: { universities: University[]; records: CostRecord[] } = JSON.parse(readFileSync(file, "utf8"));
  const university = universities.find((each) => each.id === `test-${number}`);
  const stay = { housing, studyMonths: university.study_months, semesters: university.semesters, trips: null };
  return calculate(stay, costsFrom(university, records, housing), rates);
}

function expectShown(total: Total | null, shown: Shown | null) {
  if (shown === null) {
    expect(total).toBeNull();
    return;
  }
  const near = (value: number | null) => (value === null ? null : expect.closeTo(value, 6));
  const { low, high = low, missing = [], withoutRate = [], unconverted = [] } = shown;
  expect(total).toEqual({
    low: near(low), high: near(high), missing, withoutRate,
    unconverted: unconverted.map(([currency, sum]) => ({ currency, low: near(sum), high: near(sum) })),
    complete: missing.length === 0 && withoutRate.length === 0,
  });
}

const known = (low: number, high = low): Shown => ({ low, high });
const noRent = (low: number): Shown => ({ low, missing: ["rent", "utilities"] });
const inKronor = (low: number | null, sum: number): Shown => ({ low, withoutRate: ["rent", "food"], unconverted: [["SEK", sum]] });
const none = (missing: CostId[]): Shown => ({ low: null, missing });

const TABLE: [string, number, Housing, Rates, Row][] = [
  ["1: all known", 1, "campus", {},
    { month: known(542), start: known(1110), year: known(5520), withTuition: known(7520), deposit: known(300), lost: known(5820) }],
  ["1, at home: food is unknown", 1, "home", {},
    {
      month: { low: 42, missing: ["food"] }, start: { low: 310, missing: ["food"] }, year: { low: 520, missing: ["food"] },
      withTuition: { low: 2520, missing: ["food"] }, deposit: null, lost: null,
    }],
  ["2: rent missing", 2, "campus", {},
    { month: noRent(220), start: noRent(420), year: noRent(2200), withTuition: noRent(2200), deposit: known(200), lost: noRent(2400) }],
  ["3: deposit not refundable", 3, "campus", {},
    { month: known(600), start: known(1100), year: known(6500), withTuition: known(6500), deposit: known(500), lost: null }],
  ["4: ticket per semester", 4, "campus", {},
    { month: known(515), start: known(575), year: known(5150), withTuition: known(5150), deposit: null, lost: null }],
  ["5: another currency", 5, "campus", {},
    { month: inKronor(null, 6000), start: inKronor(50, 6000), year: inKronor(50, 60000), withTuition: inKronor(50, 60000), deposit: null, lost: null }],
  ["5, with an invented rate", 5, "campus", { SEK: { perEuro: 10, date: "2026-12-30" } },
    { month: known(600), start: known(650), year: known(6050), withTuition: known(6050), deposit: null, lost: null }],
  ["6: compulsory meal plan", 6, "campus", {},
    { month: known(530), start: known(530), year: known(5300), withTuition: known(5300), deposit: null, lost: null }],
  ["6, off campus", 6, "off_campus", {},
    { month: known(620), start: known(620), year: known(6200), withTuition: known(6200), deposit: null, lost: null }],
  ["7: no costs", 7, "campus", {},
    {
      month: none(["rent", "utilities", "food", "transport", "travel_home", "service_fees", "materials", "insurance", "official_costs", "personal"]),
      start: none(["rent", "utilities", "deposit", "food", "transport", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal"]),
      year: none(["rent", "utilities", "food", "transport", "travel_home", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal"]),
      withTuition: none([
        "rent", "utilities", "food", "transport", "travel_home", "tuition", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal"]),
      deposit: none(["deposit"]),
      lost: none([
        "rent", "utilities", "deposit", "food", "transport", "travel_home", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal"]),
    }],
  ["8: 12 rents and a range", 8, "campus", {},
    { month: known(500, 560), start: known(800, 860), year: known(5600, 6320), withTuition: known(5600, 6320), deposit: known(300), lost: known(5900, 6620) }],
];

describe("the test universities", () => {
  it.each(TABLE)("%s", (_, number, housing, rates, row) => {
    const result = resultOf(number, housing, rates);
    expectShown(result.month, row.month);
    expectShown(result.start, row.start);
    expectShown(result.year, row.year);
    expectShown(result.yearWithTuition, row.withTuition);
    expectShown(result.deposit, row.deposit);
    expectShown(result.yearIfDepositLost, row.lost);
  });
});
