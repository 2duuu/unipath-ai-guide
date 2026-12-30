/**
 * Filling an estimate from cost records ("From records to costs" in docs/decisions/0036-cost-calculator.md),
 * and the 10 test universities from the file to the totals. All amounts are invented; the expected ones are worked out by hand.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { costsFrom, extrasFrom } from "@/lib/costRecords";
import { calculate, emptyCosts } from "@/lib/costs";
import type { Cost, CostId, Currency, Extra, Housing, Rates, Result, Total } from "@/lib/costs";

type University = Parameters<typeof costsFrom>[0];
type CostRecord = Parameters<typeof costsFrom>[1][number];

const UNIVERSITY: University = {
  id: "own", name_en: "Synthetic One", name_ro: "Sintetica Unu", city: "Testville", country: "Testland", study_months: 10, semesters: 2,
};

/** A record of the university, 100 euros per month unless the details say something else. */
function record(item: CostRecord["item"], details: Partial<CostRecord> = {}): CostRecord {
  const base: CostRecord = {
    id: "", scope: "university", scope_id: "own", item, variant: null, label_en: null, label_ro: null, amount_min: 100, amount_max: 100,
    currency: "EUR", frequency: "month", months_billed: null, applies_to: null, compulsory: null, refundable: null, includes: null, basis: "invented", source_url: null, excerpt: null,
    retrieved_at: null, academic_year: null, status: "found", ...details,
  };
  return { ...base, id: [base.scope_id, item, base.variant].filter((part) => part !== null).join("/") };
}
const NO_AMOUNT = { amount_min: null, amount_max: null, currency: null, frequency: null } as const;
const notPublished = (item: CostRecord["item"], details: Partial<CostRecord> = {}) => record(item, { ...NO_AMOUNT, status: "not_published", ...details });
const CITY = { scope: "city", scope_id: "Testville" } as const;
const COUNTRY = { scope: "country", scope_id: "Testland" } as const;
const ZERO = { amount_min: 0, amount_max: 0 };

const fill = (records: CostRecord[], housing: Housing = "campus") => costsFrom(UNIVERSITY, records, housing);
const filled = (low: number, records: string[], details: Partial<Cost> = {}): Cost => ({
  state: "amount", low, high: low, currency: "EUR", frequency: "month", months: null, refundable: null, records, ...details,
});

describe("one record for one cost", () => {
  it("leaves everything as in a new estimate without records", () => {
    for (const housing of ["campus", "off_campus", "home"] as const) expect(fill([], housing)).toEqual(emptyCosts());
  });

  it.each<[CostId, CostRecord["item"], Cost["frequency"]]>([
    ["transport", "transport_ticket", "semester"], ["tuition", "tuition", "semester"], ["materials", "materials", "year"],
    ["arrival_travel", "arrival_travel", "once"], ["arrival_stay", "arrival_stay", "once"], ["travel_home", "travel_home", "trip"], ["personal", "personal", "month"], ["insurance", "health_insurance", "year"],
  ])("fills %s from %s, as it is written there", (id, item, frequency) => {
    const costs = fill([record(item, { amount_min: 80, amount_max: 95, currency: "SEK", frequency })]);
    expect(costs).toEqual({ ...emptyCosts(), [id]: filled(80, [`own/${item}`], { high: 95, currency: "SEK", frequency }) });
  });

  it.each(["not_published", "not_searched"] as const)("keeps a cost unknown when its record is %s", (status) => {
    expect(fill([record("tuition", { ...NO_AMOUNT, status })])).toEqual(emptyCosts());
  });

  it.each<[string, CostRecord[]]>([
    ["not published", [notPublished("arrival_stay")]],
    ["per month", [record("arrival_stay")]],
    ["there in two variants", ["a", "b"].map((variant) => record("arrival_stay", { variant, frequency: "once" }))],
  ])("does not say that the accommodation on the way is not paid when its record is %s", (_, records) => {
    expect(fill(records)).toEqual({ ...emptyCosts(), arrival_stay: { ...emptyCosts().arrival_stay, state: "unknown" } });
  });

  it("keeps a known 0", () => {
    expect(fill([record("personal", ZERO)]).personal).toEqual(filled(0, ["own/personal"]));
  });

  it("uses the university's own records and those of its city and country, and no others", () => {
    const costs = fill([
      record("transport_ticket", CITY), record("health_insurance", COUNTRY),
      record("university_deposit", { scope: "country", scope_id: "Elsewhere", frequency: "once" }),
      record("travel_home", { scope: "country", scope_id: "Testville", frequency: "trip" }),
      record("food", { scope: "city", scope_id: "Elsewhere" }),
      record("tuition", { scope_id: "other", frequency: "year" }),
      record("personal", { scope: "city", scope_id: "own" }),
      record("materials", { scope: "university", scope_id: "Testville", frequency: "year" }),
    ]);
    expect(costs).toEqual({ ...emptyCosts(), transport: filled(100, ["Testville/transport_ticket"]), insurance: filled(100, ["Testland/health_insurance"]) });
  });
});

describe("a record whose frequency the cost does not allow", () => {
  const NOT_ALLOWED: [CostId, CostRecord["frequency"], CostRecord["item"][], Cost["frequency"]][] = [
    ["rent", "year", ["campus_rent"], "month"],
    ["deposit", "month", ["campus_deposit"], "once"],
    ["food", "semester", ["food"], "month"],
    ["transport", "once", ["transport_ticket"], "month"],
    ["arrival_travel", "trip", ["arrival_travel"], "once"],
    ["travel_home", "month", ["travel_home"], "trip"],
    ["tuition", "month", ["tuition"], "year"],
    ["university_deposit", "year", ["university_deposit"], "once"],
    ["entry_fees", "year", ["application_fee", "enrolment_fee"], "once"],
    ["service_fees", "month", ["student_union_fee", "service_fee"], "semester"],
    ["materials", "month", ["materials"], "year"],
    ["insurance", "semester", ["health_insurance"], "month"],
    ["official_costs", "semester", ["local_tax", "visa_fee", "residence_permit_fee"], "year"],
    ["personal", "year", ["personal"], "month"],
  ];

  it.each(NOT_ALLOWED)("makes %s unknown when it is per %s", (_, frequency, items) => {
    expect(fill(items.map((item) => record(item, { frequency })))).toEqual(emptyCosts());
  });

  it.each(NOT_ALLOWED)("still knows that %s is 0 when it is 0 per %s", (id, frequency, items, usual) => {
    expect(fill(items.map((item) => record(item, { ...ZERO, frequency })))).toEqual({
      ...emptyCosts(), [id]: filled(0, items.map((item) => `own/${item}`), { frequency: usual }),
    });
  });

  it("leaves such a 0 out of a sum", () => {
    const costs = fill([
      record("student_union_fee", { amount_min: 30, amount_max: 30, frequency: "semester" }), record("service_fee", { ...ZERO, frequency: "once" }),
    ]);
    expect(costs.service_fees).toEqual(filled(30, ["own/student_union_fee", "own/service_fee"], { frequency: "semester" }));
  });

  it("does not know the utilities from such a rent, but does from a rent of 0", () => {
    const rent = (details: Partial<CostRecord>) => record("campus_rent", { frequency: "year", includes: ["utilities"], ...details });
    expect(fill([rent({})])).toEqual(emptyCosts());
    expect(fill([rent(ZERO)])).toEqual({
      ...emptyCosts(), rent: filled(0, ["own/campus_rent"]), utilities: { ...emptyCosts().utilities, state: "not_paid", records: ["own/campus_rent"] },
    });
  });

  it("does not fall back to food for a compulsory meal plan", () => {
    expect(fill([record("meal_plan", { compulsory: true, frequency: "semester" }), record("food")])).toEqual(emptyCosts());
  });
});

describe("an item in several scopes", () => {
  const ticket = (amount: number, details: Partial<CostRecord> = {}) => record("transport_ticket", { amount_min: amount, amount_max: amount, ...details });
  const own = ticket(30);
  const city = ticket(20, CITY);
  const country = ticket(10, COUNTRY);
  const noOwn = notPublished("transport_ticket");
  const noCity = notPublished("transport_ticket", CITY);
  const noCountry = notPublished("transport_ticket", COUNTRY);

  it.each<[string, CostRecord[], Cost]>([
    ["the university before the city and the country", [own, city, country], filled(30, ["own/transport_ticket"])],
    ["the city before the country", [city, country], filled(20, ["Testville/transport_ticket"])],
    ["the city when the university publishes nothing", [noOwn, city, country], filled(20, ["Testville/transport_ticket"])],
    ["the country when it is the only one found", [noOwn, noCity, country], filled(10, ["Testland/transport_ticket"])],
    ["the university when only the others are not found", [own, noCity, noCountry], filled(30, ["own/transport_ticket"])],
    ["a known 0 of the university before a price of the city", [ticket(0), city], filled(0, ["own/transport_ticket"])],
    ["none when none is found", [noOwn, noCity, noCountry], emptyCosts().transport],
  ])("takes %s", (_, records, transport) => {
    expect(fill(records)).toEqual({ ...emptyCosts(), transport });
    expect(fill([...records].reverse())).toEqual({ ...emptyCosts(), transport });
  });

  it("can take the parts of one cost from different scopes", () => {
    const part = (item: CostRecord["item"], amount: number, scope: Partial<CostRecord>) =>
      record(item, { amount_min: amount, amount_max: amount, frequency: "year", ...scope });
    const costs = fill([part("residence_permit_fee", 4, COUNTRY), part("visa_fee", 2, {}), part("visa_fee", 50, COUNTRY), part("local_tax", 1, CITY)]);
    expect(costs).toEqual({
      ...emptyCosts(), official_costs: filled(7, ["Testville/local_tax", "own/visa_fee", "Testland/residence_permit_fee"], { frequency: "year" }),
    });
  });

  it("knows the utilities from the rent of the city", () => {
    const costs = fill([notPublished("private_rent"), record("private_rent", { ...CITY, includes: ["utilities"] })], "off_campus");
    expect(costs.rent).toEqual(filled(100, ["Testville/private_rent"]));
    expect(costs.utilities).toEqual({ ...emptyCosts().utilities, state: "not_paid", records: ["Testville/private_rent"] });
  });
});

describe("variants of an item", () => {
  const single = record("campus_rent", { variant: "single" });
  const double = record("campus_rent", { variant: "double" });

  it("fills the cost when there is only one", () => {
    expect(fill([single]).rent).toEqual(filled(100, ["own/campus_rent/single"]));
  });

  it.each<[string, CostRecord[]]>([
    ["two are found", [single, double]],
    ["one has no variant", [record("campus_rent"), double]],
    ["one of them is not published", [single, notPublished("campus_rent", { variant: "double" })]],
    ["all include the utilities", ["single", "double"].map((variant) => record("campus_rent", { variant, includes: ["utilities"] }))],
    ["the one that is found includes the utilities", [
      record("campus_rent", { variant: "single", includes: ["utilities"] }), notPublished("campus_rent", { variant: "double" })]],
    ["one record of several is not published", [
      record("application_fee", { frequency: "once" }), record("enrolment_fee", { variant: "a", frequency: "once" }),
      notPublished("enrolment_fee", { variant: "b" })]],
    ["the city has one price", [single, double, record("campus_rent", CITY)]],
    ["a cost of several records has them", [
      record("application_fee", { frequency: "once" }), record("enrolment_fee", { variant: "a", frequency: "once" }),
      record("enrolment_fee", { variant: "b", frequency: "once" })]],
    ["two meal plans are compulsory", [
      record("meal_plan", { variant: "a", compulsory: true }), record("meal_plan", { variant: "b", compulsory: true }), record("food")]],
    ["one of two meal plans is compulsory", [
      record("meal_plan", { variant: "a", compulsory: true }), record("meal_plan", { variant: "b", compulsory: false }), record("food")]],
    ["no meal plan is compulsory", [
      record("meal_plan", { variant: "a", compulsory: false }), record("meal_plan", { variant: "b", compulsory: null }), record("food")]],
    ["one of two meal plans is not published", [
      record("meal_plan", { variant: "a", compulsory: false }), notPublished("meal_plan", { variant: "b" }), record("food")]],
  ])("does not choose for the student: %s", (_, records) => {
    expect(fill(records)).toEqual(emptyCosts());
  });

  it("does not matter in a scope that is not used", () => {
    const [a, b] = [record("campus_rent", { ...CITY, variant: "a" }), record("campus_rent", { ...CITY, variant: "b" })];
    expect(fill([a, b, record("campus_rent")]).rent).toEqual(filled(100, ["own/campus_rent"]));
    const none = ["a", "b"].map((variant) => notPublished("campus_rent", { variant }));
    expect(fill([...none, record("campus_rent", CITY)]).rent).toEqual(filled(100, ["Testville/campus_rent"]));
  });

  it("of a meal plan do not matter off campus", () => {
    const plans = ["a", "b"].map((variant) => record("meal_plan", { variant, compulsory: true }));
    expect(fill([...plans, record("food")], "off_campus").food).toEqual(filled(100, ["own/food"]));
  });
});

describe("a fee that includes the ticket", () => {
  const WITH = { includes: ["transport_ticket"] } satisfies Partial<CostRecord>;
  const union = (details: Partial<CostRecord> = {}) => record("student_union_fee", { amount_min: 200, amount_max: 200, frequency: "semester", ...details });
  const service = (details: Partial<CostRecord> = {}) => record("service_fee", { amount_min: 40, amount_max: 40, frequency: "semester", ...details });
  const ticket = record("transport_ticket", { amount_min: 30, amount_max: 30 });
  const cityTicket = record("transport_ticket", { ...CITY, amount_min: 20, amount_max: 20 });
  const paidWith = (id: string): Cost => ({ ...emptyCosts().transport, state: "not_paid", records: [id] });

  it.each<[string, CostRecord[], string]>([
    ["the student union fee", [union(WITH)], "own/student_union_fee"],
    ["the service fee", [service(WITH)], "own/service_fee"],
    ["the service fee, when the student union fee does not include it", [union({ includes: ["internet"] }), service(WITH)], "own/service_fee"],
    ["the service fee, when the student union fee is not published", [notPublished("student_union_fee", WITH), service(WITH)], "own/service_fee"],
    ["the student union fee, when both include it", [service(WITH), union(WITH)], "own/student_union_fee"],
    ["a fee of 0", [union({ ...ZERO, ...WITH })], "own/student_union_fee"],
    ["a fee that includes more", [union({ includes: ["internet", "transport_ticket"] })], "own/student_union_fee"],
    ["the fee of the city, when the university publishes none", [notPublished("student_union_fee"), union({ ...CITY, ...WITH })], "Testville/student_union_fee"],
  ])("pays for the transport: %s", (_, fees, id) => {
    for (const housing of ["campus", "off_campus", "home"] as const) {
      expect(fill(fees, housing).transport).toEqual(paidWith(id));
      expect(fill([ticket, cityTicket, ...fees], housing).transport).toEqual(paidWith(id));
    }
  });

  it.each<[string, CostRecord[]]>([
    ["not stated", [union(), service()]], ["not included", [union({ includes: [] }), service({ includes: ["internet"] })]],
    ["included in a fee that is not published", [notPublished("student_union_fee", WITH)]],
    ["included in a fee that was not searched", [record("service_fee", { ...NO_AMOUNT, ...WITH, status: "not_searched" })]],
    ["included in each variant of a fee", [union({ ...WITH, variant: "a" }), union({ ...WITH, variant: "b" })]],
    ["included in one variant of a fee", [service({ ...WITH, variant: "a" }), service({ variant: "b" })]],
    ["included in a variant next to one that is not published", [union({ ...WITH, variant: "a" }), notPublished("student_union_fee", { variant: "b" })]],
    ["included only in the fee of a country that is not used", [union(), union({ ...COUNTRY, ...WITH })]],
    ["included in the fee of another university", [union({ ...WITH, scope_id: "other" })]],
  ])("does not pay for it: %s", (_, fees) => {
    expect(fill(fees).transport).toEqual(emptyCosts().transport);
    expect(fill([...fees, ticket]).transport).toEqual(filled(30, ["own/transport_ticket"]));
  });

  it("is counted once, as a fee", () => {
    const costs = fill([union(WITH), service(), ticket]);
    expect(costs).toEqual({
      ...emptyCosts(), transport: paidWith("own/student_union_fee"),
      service_fees: filled(240, ["own/student_union_fee", "own/service_fee"], { frequency: "semester" }),
    });
    const { month } = calculate({ housing: "campus", studyMonths: 10, semesters: 2, trips: 0 }, costs, {});
    expectShown(month, { low: 48, missing: ["rent", "utilities", "food", "materials", "insurance", "official_costs", "personal"] });
  });
});

describe("the deposit of the university", () => {
  it.each([true, false, null])("is the same wherever the student lives, with refundable %s", (refundable) => {
    const deposit = record("university_deposit", { amount_min: 900, amount_max: 1000, frequency: "once", refundable });
    for (const housing of ["campus", "off_campus", "home"] as const) {
      expect(fill([deposit], housing)).toEqual({
        ...emptyCosts(), university_deposit: filled(900, ["own/university_deposit"], { high: 1000, frequency: "once", refundable }),
      });
    }
  });
});

describe("special costs", () => {
  const special = (variant: string, details: Partial<CostRecord> = {}) =>
    record("special", { variant, label_en: "Synthetic fee", label_ro: "Taxă sintetică", ...details });
  const extras = (records: CostRecord[]) => extrasFrom(UNIVERSITY, records);

  it("has none without special records", () => {
    expect(extras([])).toEqual([]);
    expect(extras([record("food"), record("local_tax", COUNTRY)])).toEqual([]);
  });

  it("makes one of each record, in their order, from every scope", () => {
    expect(extras([
      special("tv", { ...COUNTRY, amount_min: 15, amount_max: 18 }), record("food"), special("card", { amount_min: 5, amount_max: 5, frequency: "year" }),
      special("tax", { ...CITY, amount_min: 70, amount_max: 70, currency: "SEK", frequency: "once" }), special("tv", { ...ZERO, frequency: "semester" }),
    ])).toEqual<Extra[]>([
      { id: "Testland/special/tv", cost: filled(15, ["Testland/special/tv"], { high: 18 }) },
      { id: "own/special/card", cost: filled(5, ["own/special/card"], { frequency: "year" }) },
      { id: "Testville/special/tax", cost: filled(70, ["Testville/special/tax"], { currency: "SEK", frequency: "once" }) },
      { id: "own/special/tv", cost: filled(0, ["own/special/tv"], { frequency: "semester" }) },
    ]);
  });

  it.each(["once", "month", "semester", "year", "trip"] as const)("allows one per %s", (frequency) => {
    expect(extras([special("fee", { ...COUNTRY, frequency })])).toEqual([{ id: "Testland/special/fee", cost: filled(100, ["Testland/special/fee"], { frequency }) }]);
  });

  it.each(["not_published", "not_searched"] as const)("keeps one that is %s, as unknown", (status) => {
    expect(extras([special("fee", { ...COUNTRY, ...NO_AMOUNT, status })])).toEqual([
      { id: "Testland/special/fee", cost: { ...filled(0, []), state: "unknown", frequency: "year" } },
    ]);
  });

  it("leaves out those of another university, city or country", () => {
    expect(extras([
      special("a", { scope_id: "other" }), special("b", { scope: "city", scope_id: "Elsewhere" }), special("c", { scope: "country", scope_id: "Elsewhere" }),
      special("d", { scope: "country", scope_id: "Testville" }),
    ])).toEqual([]);
  });

  it("are not in the costs", () => {
    expect(fill([special("fee", COUNTRY)])).toEqual(emptyCosts());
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

  it("leaves a 0 out of the sum, whatever its currency and frequency, but lists its record", () => {
    const costs = fill([
      record("student_union_fee", { amount_min: 30, amount_max: 30, frequency: "semester" }), record("service_fee", { ...ZERO, currency: "RON", frequency: "year" }),
    ]);
    expect(costs.service_fees).toEqual(filled(30, ["own/student_union_fee", "own/service_fee"], { frequency: "semester" }));
  });

  it("is a known 0 when all are 0, with the default frequency in euros", () => {
    const costs = fill([
      record("student_union_fee", { ...ZERO, currency: "RON", frequency: "year" }), record("service_fee", { ...ZERO, currency: "RON", frequency: "year" }),
    ]);
    expect(costs.service_fees).toEqual(filled(0, ["own/student_union_fee", "own/service_fee"], { frequency: "semester" }));
  });
});

describe("at home", () => {
  it("does not fill what is not counted, or food", () => {
    const costs = fill([
      record("campus_rent", { includes: ["utilities"] }), record("campus_deposit", { frequency: "once" }),
      record("private_rent", { includes: ["utilities"] }), record("private_deposit", { frequency: "once" }),
      record("meal_plan", { compulsory: true }), record("food"), record("travel_home", { frequency: "trip" }), record("transport_ticket"),
      record("arrival_travel", { frequency: "once" }), record("arrival_stay", { frequency: "once" }),
    ], "home");
    expect(costs).toEqual({ ...emptyCosts(), transport: filled(100, ["own/transport_ticket"]) });
  });
});

// --- The 10 test universities, from the shipped file to the totals ---

interface Shown { low: number | null; high?: number; missing?: string[]; withoutRate?: string[]; unconverted?: [Currency, number][] }
interface Row { month: Shown; start: Shown; year: Shown; withTuition: Shown; deposits: [Result["deposits"][number]["id"], Shown][]; lost: Shown | null }

function resultOf(number: number, housing: Housing, rates: Rates) {
  const file = path.resolve(__dirname, "../../../backend/data/sample_costs.json");
  const { universities, records }: { universities: University[]; records: CostRecord[] } = JSON.parse(readFileSync(file, "utf8"));
  const university = universities.find((each) => each.id === `test-${number}`);
  const stay = { housing, studyMonths: university.study_months, semesters: university.semesters, trips: null };
  return calculate(stay, costsFrom(university, records, housing), rates, extrasFrom(university, records));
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
const none = (missing: string[]): Shown => ({ low: null, missing });

const TABLE: [string, number, Housing, Rates, Row][] = [
  ["1: all known", 1, "campus", {},
    { month: known(542), start: known(1110), year: known(5520), withTuition: known(7520), deposits: [["deposit", known(300)]], lost: known(5820) }],
  ["1, at home: food is unknown", 1, "home", {},
    {
      month: { low: 42, missing: ["food"] }, start: { low: 310, missing: ["food"] }, year: { low: 520, missing: ["food"] },
      withTuition: { low: 2520, missing: ["food"] }, deposits: [], lost: null,
    }],
  ["2: rent missing", 2, "campus", {},
    { month: noRent(220), start: noRent(420), year: noRent(2200), withTuition: noRent(2200), deposits: [["deposit", known(200)]], lost: noRent(2400) }],
  ["3: deposit not refundable", 3, "campus", {},
    { month: known(600), start: known(1100), year: known(6500), withTuition: known(6500), deposits: [["deposit", known(500)]], lost: null }],
  ["4: ticket per semester", 4, "campus", {},
    { month: known(515), start: known(575), year: known(5150), withTuition: known(5150), deposits: [], lost: null }],
  ["5: another currency", 5, "campus", {},
    { month: inKronor(null, 6000), start: inKronor(50, 6000), year: inKronor(50, 60000), withTuition: inKronor(50, 60000), deposits: [], lost: null }],
  ["5, with an invented rate", 5, "campus", { SEK: { perEuro: 10, date: "2026-12-30" } },
    { month: known(600), start: known(650), year: known(6050), withTuition: known(6050), deposits: [], lost: null }],
  ["6: compulsory meal plan", 6, "campus", {},
    { month: known(530), start: known(530), year: known(5300), withTuition: known(5300), deposits: [], lost: null }],
  ["6, off campus", 6, "off_campus", {},
    { month: known(620), start: known(620), year: known(6200), withTuition: known(6200), deposits: [], lost: null }],
  ["7: no costs", 7, "campus", {},
    {
      month: none(["rent", "utilities", "food", "transport", "travel_home", "service_fees", "materials", "insurance", "official_costs", "personal"]),
      start: none([
        "rent", "utilities", "deposit", "food", "transport", "arrival_travel", "university_deposit", "entry_fees", "service_fees", "materials", "insurance", "official_costs",
        "personal"]),
      year: none([
        "rent", "utilities", "food", "transport", "arrival_travel", "travel_home", "entry_fees", "service_fees", "materials", "insurance", "official_costs",
        "personal"]),
      withTuition: none([
        "rent", "utilities", "food", "transport", "arrival_travel", "travel_home", "tuition", "entry_fees", "service_fees", "materials", "insurance",
        "official_costs", "personal"]),
      deposits: [["deposit", none(["deposit"])], ["university_deposit", none(["university_deposit"])]],
      lost: none([
        "rent", "utilities", "deposit", "food", "transport", "arrival_travel", "travel_home", "university_deposit", "entry_fees", "service_fees", "materials",
        "insurance", "official_costs", "personal"]),
    }],
  ["8: 12 rents and a range", 8, "campus", {},
    { month: known(500, 560), start: known(800, 860), year: known(5600, 6320), withTuition: known(5600, 6320), deposits: [["deposit", known(300)]], lost: known(5900, 6620) }],
  ["9: two deposits and special costs of a country", 9, "campus", {},
    {
      month: known(715), start: known(2255), year: known(8190), withTuition: known(8190),
      deposits: [["deposit", known(500)], ["university_deposit", known(1000)]], lost: known(8690),
    }],
  ["9, at home: the special costs still count", 9, "home", {},
    {
      month: { low: 15, missing: ["food"] }, start: { low: 1055, missing: ["food"] }, year: { low: 1190, missing: ["food"] },
      withTuition: { low: 1190, missing: ["food"] }, deposits: [["university_deposit", known(1000)]], lost: null,
    }],
  ["10: the trip there by car", 10, "campus", {},
    { month: known(500), start: known(810), year: known(5310), withTuition: known(5310), deposits: [], lost: null }],
  ["10, at home: there is no trip, and food is unknown", 10, "home", {},
    { month: none(["food"]), start: none(["food"]), year: none(["food"]), withTuition: none(["food"]), deposits: [], lost: null }],
];

describe("the test universities", () => {
  it.each(TABLE)("%s", (_, number, housing, rates, row) => {
    const result = resultOf(number, housing, rates);
    expectShown(result.month, row.month);
    expectShown(result.start, row.start);
    expectShown(result.year, row.year);
    expectShown(result.yearWithTuition, row.withTuition);
    expect(result.deposits.map(({ id }) => id)).toEqual(row.deposits.map(([id]) => id));
    row.deposits.forEach(([, shown], index) => expectShown(result.deposits[index].total, shown));
    expectShown(result.yearIfDepositsLost, row.lost);
  });
});
