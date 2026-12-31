/**
 * An estimate on the page "Cost calculator": the form and the totals (docs/decisions/0036-cost-calculator.md, "Page").
 * Everything is real except HTTP and the clock. The list and the locked page: Costs.list.test.tsx. Saving: Costs.saving.test.tsx.
 * The period and the scholarship: Costs.period.test.tsx. The currency of the totals: Costs.currency.test.tsx. Other costs of a country and own extras: Costs.country.test.tsx. The test universities: Costs.testData.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { errorOf, resetClock } from "@/test/applications";
import { address, reload, server, stored, textOf, visited } from "@/test/quizResults";
import { alerts, main, page, seconds } from "@/test/training";
import {
  CALCULATOR, COST_TEXT, EXAMPLE, atLeast, compared, costGroup, choose, cost, enter, expectPeriod, expectTotals, field, findTotal, live, missing, money, notPaid,
  openNew, openSaved, optionsOf, paid, press, queryCost, queryField, savedContent, showCost, signedIn, startClock, totalRegion, type, withCosts,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const own = COST_TEXT.en;
const OTHERS = ["utilities", "arrival_travel", "travel_home", "university_deposit", "entry_fees", "service_fees", "materials", "insurance", "official_costs", "personal"] as const;
const not = { state: "not_paid" as const };

describe.each(LANGUAGES)("an estimate in %s", (language) => {
  const text = COST_TEXT[language];

  it("gives the totals of the owner's example, saves it and shows it again after a reload", async () => {
    await openNew(language);
    await expectTotals(language, { month: text.none, start: text.none, year: text.none });
    type(text.university, "Synthetic University");
    type(text.program, "Robotics");
    enter(language, "deposit", "1000");
    enter(language, "rent", "650");
    enter(language, "food", "200");
    choose(text.howOften, text.frequencies.semester, costGroup(text.costs.transport));
    notPaid(language, ...OTHERS);
    await expectTotals(language, {
      month: atLeast(language, 850), semester: atLeast(language, 4250), year: atLeast(language, 8500), degree: atLeast(language, 25_500),
      start: atLeast(language, 1850), lost: atLeast(language, 9500),
    });
    await expectPeriod(language, "year", { living: atLeast(language, 8500), tuition: text.none });
    expect(textOf(totalRegion(language))).toContain(text.missing);
    expect(missing(language)).toEqual([text.costs.transport, text.costs.tuition]);
    expect(textOf(totalRegion(language)).split(text.costs.deposit)[1]).toContain(money(language, 1000));
    await seconds(2.5);
    await waitFor(() => expect(savedContent()).toEqual({ ...EXAMPLE, university: "Synthetic University", program: "Robotics" }));

    // With the price of the ticket, nothing but the tuition is missing.
    enter(language, "transport", "50");
    await expectTotals(language, { month: atLeast(language, 860), start: money(language, 1900), year: atLeast(language, 8600) });
    await expectPeriod(language, "month", { living: money(language, 860) });
    expect(missing(language)).toEqual([text.costs.tuition]);
    await seconds(2.5);

    await reload(CALCULATOR, language);
    await press(new RegExp("^Robotics, Synthetic University"));
    await findTotal(language);
    expect(field(text.amount, costGroup(text.costs.rent))).toHaveValue("650");
    await expectTotals(language, { month: atLeast(language, 860) });
  });

  it("has the place, the five groups and each cost with its choices", async () => {
    await openNew(language);
    expect([field(text.university).value, field(text.program).value]).toEqual(["", ""]);
    expect([field(text.studyMonths).value, field(text.semesters).value, field(text.trips).value, field(text.years).value]).toEqual(["10", "2", "", "3"]);
    expect(page().getByText(text.where)).toBeInTheDocument();
    expect(page().getByRole("radio", { name: text.housing.campus })).toBeChecked();
    expect(page().getAllByRole("heading", { level: 2 }).map(textOf).filter((name) => text.groups.includes(name))).toEqual(text.groups);
    for (const name of Object.values(text.costs)) {
      const inside = costGroup(name);
      if (name === text.costs.arrival_stay) continue; // it starts as not paid: see "the trip to the university"
      expect(field(text.amount, inside), name).toHaveValue("");
      expect(field(text.currency, inside).value, name).toBe("EUR");
      expect(field(text.notPaid, inside), name).not.toBeChecked();
      const { rent, food, deposit, university_deposit } = text.costs;
      expect(queryField(text.monthsPaid, inside) !== null, `months of ${name}`).toBe([rent, food].includes(name));
      expect(within(inside).queryAllByText(text.back).length > 0, `whether ${name} is paid back`).toBe([deposit, university_deposit].includes(name));
    }
    const howOften = (name: string) => optionsOf(text.howOften, costGroup(name));
    const { month, semester, year, once } = text.frequencies;
    expect(howOften(text.costs.transport)).toEqual([month, semester, year]);
    expect(howOften(text.costs.official_costs)).toEqual([year, month, once]);
    expect(queryField(text.howOften, costGroup(text.costs.rent)), "a rent is always per month").toBeNull();
    // The words that are always there: it is no offer.
    expect(textOf(totalRegion(language))).toMatch({ en: /offer/i, ro: /ofert/i }[language]);
  });
});

describe.each(LANGUAGES)("the trip to the university in %s", (language) => {
  const text = COST_TEXT[language];
  const { transport, arrival_travel, arrival_stay, travel_home } = text.costs;

  it("is between the public transport and the trips home, with its hints", async () => {
    await openNew(language);
    const groups = [transport, arrival_travel, arrival_stay, travel_home].map(costGroup);
    groups.slice(1).forEach((group, index) =>
      expect(groups[index].compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING, textOf(group)).toBeTruthy());
    expect(textOf(costGroup(arrival_travel))).toContain(text.hints.arrival_travel);
    expect(textOf(costGroup(arrival_stay))).toContain(text.hints.arrival_stay);
    expect(field(text.notPaid, costGroup(arrival_travel))).not.toBeChecked();
    expect(field(text.notPaid, costGroup(arrival_stay)), "most students do not sleep on the way").toBeChecked();
    expect(missing(language)).toContain(arrival_travel);
    expect(missing(language)).not.toContain(arrival_stay);
  });

  it("counts before arrival and in the year, but not in the month", async () => {
    await openSaved({ ...EXAMPLE, costs: { ...EXAMPLE.costs, tuition: cost("year", not), arrival_travel: cost("once") } }, language);
    enter(language, "transport", "50");
    await expectTotals(language, { month: money(language, 860), semester: money(language, 4300), start: atLeast(language, 1900), year: atLeast(language, 8600) });
    enter(language, "arrival_travel", "220");
    await expectTotals(language, { month: money(language, 860), start: money(language, 2120), year: money(language, 8820) });
    notPaid(language, "arrival_stay"); // unticked
    await waitFor(() => expect(missing(language)).toEqual([arrival_stay]));
    enter(language, "arrival_stay", "90");
    await expectTotals(language, { month: money(language, 860), start: money(language, 2210), year: money(language, 8910) });
    await seconds(2.5);
    await waitFor(() => expect(savedContent().costs).toMatchObject({ arrival_travel: paid("once", 220), arrival_stay: paid("once", 90) }));
  });
});

describe("where the student lives", () => {
  it("leaves out what is not paid at home, and keeps the costs of each way", async () => {
    await openNew();
    enter("en", "rent", "300");
    enter("en", "food", "200");
    enter("en", "personal", "40");
    type(own.trips, "3");
    enter("en", "travel_home", "100");
    await expectTotals("en", { month: atLeast("en", 570) }); // 300 + 200 + 40 + 3 x 100 / 10
    live("en", "home");
    for (const name of ["rent", "utilities", "deposit", "arrival_travel", "arrival_stay", "travel_home"] as const) await waitFor(() => expect(queryCost(own.costs[name]), name).toBeNull());
    expect(queryField(own.trips)).toBeNull();
    expect(field(own.amount, costGroup(own.costs.food)), "food at home is another cost").toHaveValue("");
    expect(field(own.amount, costGroup(own.costs.personal))).toHaveValue("40");
    await expectTotals("en", { month: atLeast("en", 40) });
    live("en", "campus");
    await waitFor(() => expect(field(own.amount, costGroup(own.costs.rent))).toHaveValue("300"));
    await expectTotals("en", { month: atLeast("en", 570) });
  });

  it("is compared in a table without calling anything cheapest", async () => {
    const value = withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, transport: paid("semester", 50), tuition: paid("year", 1000) });
    value.homes.off_campus = { rent: paid("month", 700), utilities: paid("month", 80), deposit: paid("once", 1400, { refundable: false }), food: paid("month", 250), transport: cost("month", not) };
    value.homes.home = { food: cost("month"), transport: paid("month", 30) };
    await openSaved(value);
    const table = page().getByRole("table", { name: own.compare });
    const columns = () => within(table).getAllByRole("columnheader").map(textOf).slice(-2);
    expect(columns()).toEqual([own.month, own.start]);
    expect(compared("en", "campus")).toEqual(["€960", "€1,900"]);
    expect(compared("en", "off_campus")).toEqual(["€1,130", "€2,430"]); // 700 + 80 + 250, and 100 of the tuition or a deposit of 1400
    expect(compared("en", "home")).toEqual(["≥ €130", "≥ €30"]);
    showCost("en", "year");
    expect(columns()).toEqual([own.year, own.start]);
    expect(compared("en", "campus")).toEqual(["€9,600", "€1,900"]);
    expect(compared("en", "off_campus")).toEqual(["€12,700", "€2,430"]); // 10300 + 1400 + 1000
    expect(compared("en", "home")).toEqual(["≥ €1,300", "≥ €30"]);
    expect(textOf(main())).not.toMatch(/cheap/i);
  });
});

describe("an amount", () => {
  it.each([["12,5", 12.5], ["12.5", 12.5], ["0", 0], ["1000000", 1000000]])("%j is accepted", async (typed, amount) => {
    await openNew();
    enter("en", "personal", typed);
    expect(errorOf(field(own.amount, costGroup(own.costs.personal)))).toBe("");
    expect(missing("en")).not.toContain(own.costs.personal);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().costs.personal).toEqual(paid("month", amount)));
  });

  it.each(["abc", "-5", "1000001", "5 euros"])("%j has an error, is not saved and stays unknown until it is right", async (typed) => {
    await openNew();
    enter("en", "rent", "300");
    enter("en", "personal", typed);
    const input = () => field(own.amount, costGroup(own.costs.personal));
    await waitFor(() => expect(errorOf(input())).not.toBe(""));
    expect(input(), "what was typed stays").toHaveValue(typed);
    expect(missing("en")).toContain(own.costs.personal);
    await expectTotals("en", { month: atLeast("en", 300) });
    await seconds(2.5);
    await waitFor(() => expect(savedContent().homes.campus.rent).toEqual(paid("month", 300)));
    expect(savedContent().costs.personal).toEqual(cost("month"));
    enter("en", "personal", "50");
    expect(errorOf(input())).toBe("");
    await expectTotals("en", { month: atLeast("en", 350) });
  });

  it("is unknown again when it is emptied, and never 0", async () => {
    await openSaved(withCosts({ rent: paid("month", 300), personal: paid("month", 50) }));
    enter("en", "personal", "");
    await expectTotals("en", { month: atLeast("en", 300) });
    expect(missing("en")).toContain(own.costs.personal);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().costs.personal).toEqual(cost("month")));
  });
});

describe.each(LANGUAGES)("the sign ≥ in %s", (language) => {
  const text = COST_TEXT[language];

  it("is explained below the totals while a total has it", async () => {
    await openNew(language);
    await expectTotals(language, { month: text.none });
    expect(textOf(totalRegion(language))).not.toContain("≥");
    enter(language, "rent", "650");
    await expectTotals(language, { month: `≥ ${money(language, 650)}` });
    expect(textOf(totalRegion(language)).split(text.start)[1]).toContain(text.means);
  });

  it("is gone when nothing is missing", async () => {
    await openSaved(EXAMPLE, language);
    expect(textOf(totalRegion(language))).toContain(text.means);
    enter(language, "transport", "50");
    enter(language, "tuition", "2000");
    await expectTotals(language, { month: money(language, 1060), semester: money(language, 5300), year: money(language, 10_600), degree: money(language, 31_800) });
    // The other two ways to live keep it in their table: their own costs are still unknown.
    const others = (["off_campus", "home"] as const).map((housing) => page().getByRole("row", { name: new RegExp(`^${text.housing[housing]}`) }));
    for (const row of others) expect(textOf(row)).toContain("≥");
    expect(others.reduce((rest, row) => rest.replace(textOf(row), ""), textOf(main()))).not.toContain("≥");
  });
});

describe("the total", () => {
  it("moves the focus to the field of a cost that is missing", async () => {
    await openNew();
    await press(own.costs.insurance);
    expect(costGroup(own.costs.insurance)).toContainElement(document.activeElement as HTMLElement);
    expect(field(own.amount, costGroup(own.costs.insurance))).toHaveFocus();
  });

  it("says whether each deposit is paid back, and counts one that is not in the year", async () => {
    await openSaved({ ...EXAMPLE, costs: { ...EXAMPLE.costs, tuition: paid("year", 2000), university_deposit: paid("once", 500) } });
    enter("en", "transport", "50");
    await expectTotals("en", { year: "€10,600", degree: "€31,800", lost: "€12,100" });
    const before = textOf(totalRegion());
    choose(own.back, own.backChoices[2], costGroup(own.costs.university_deposit)); // no
    await expectTotals("en", { start: "€2,400", month: "€1,060", year: "€11,100", degree: "€32,300", lost: "€12,100" });
    expect(textOf(totalRegion()).replace(/[\d,]/g, ""), "it says so in words").not.toBe(before.replace(/[\d,]/g, ""));
    choose(own.back, own.backChoices[2], costGroup(own.costs.deposit));
    await expectTotals("en", { year: "€12,100", degree: "€33,300" }); // each deposit once
    showCost("en", "year");
    expect(textOf(totalRegion())).not.toContain(own.lost);
  });

  it("says so when more months of rent are paid than of study", async () => {
    await openSaved(withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, transport: cost("month", not), tuition: cost("year", not) }));
    await expectTotals("en", { year: "€8,500" });
    const words = () => textOf(totalRegion()).replace(/[\d,]/g, "");
    const before = words();
    type(own.monthsPaid, "12", costGroup(own.costs.rent));
    await expectTotals("en", { month: "€850", semester: "€4,900", year: "€9,800" }); // 12 x 650 + 10 x 200
    expect(words()).not.toBe(before);
    expect(words()).toMatch(/rent/i);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().homes.campus.rent.months).toBe(12));
  });

  it("rounds to whole euros only at the end", async () => {
    await openSaved(withCosts({
      ...EXAMPLE.homes.campus, ...EXAMPLE.costs, rent: paid("month", 100.4), food: paid("month", 100.4), transport: cost("month", not), tuition: cost("year", not),
    }));
    await expectTotals("en", { month: "€201", semester: "€1,004", year: "€2,008" });
  });
});

it("puts no name or amount into the address, the browser's storage or the title", async () => {
  await openNew();
  type(own.university, "Private synthetic university");
  enter("en", "rent", "731942");
  await seconds(2.5);
  await waitFor(() => expect(savedContent().university).toBe("Private synthetic university"));
  expect(address()).toBe(CALCULATOR);
  const kept = [...stored, ...visited, document.title, ...server.sent.map(({ url }) => url)].join(" ");
  expect(kept).not.toMatch(/Private synthetic|731942/);
  expect(alerts()).toBe("");
});
