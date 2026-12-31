/**
 * The cost calculator on the real site (docs/decisions/0036-cost-calculator.md, "Part 2"). Only HTTP is fake.
 * costsText.json holds the strings that the contract fixes. The markup is open in it, so everything is found by role, name and text.
 * All names and amounts are invented. The test universities are those of backend/data/sample_costs.json.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { InternalAxiosRequestConfig } from "axios";
import type { CostRecord, CostUniversity } from "@/lib/costRecords";
import type { Language } from "./comparisonFixtures";
import { HOME_ZONE, clock, signedIn as signedInWithEntries } from "./applications";
import { say } from "./documents";
import { PACKAGE_INFO, openSite, packageInfo, server, textOf } from "./quizResults";
import { flush, main, page } from "./training"; // it also stops what earlier tests left listening to the window
import texts from "./costsText.json";

export const COST_TEXT = texts;
export const COSTS = "/api/costs";
export const ESTIMATES = "/api/costs/estimates";
export const EXPORTS = "/api/costs/exports";
export const RATES = "/api/costs/rates";
export const CALCULATOR = "/cost-calculator";
export type CostName = keyof typeof texts.en.costs;

// --- What an estimate holds ---

export interface SavedCost {
  state: "unknown" | "not_paid" | "amount" | "record"; amount: number | null; currency: string; frequency: string; months: number | null; refundable: boolean | null;
}
export interface Content {
  university: string; program: string; test_university: string | null; country: string | null; housing: "campus" | "off_campus" | "home";
  study_months: number; semesters: number; trips: number | null;
  homes: Record<"campus" | "off_campus" | "home", Record<string, SavedCost>>; costs: Record<string, SavedCost>;
  extras: { name: string; from: string | null; cost: SavedCost }[]; currency: string;
  years: number; scholarship: SavedScholarship;
}
export interface SavedScholarship { amount: number | null; currency: string; frequency: string }
export const scholarship = (amount: number | null, frequency = "month", currency = "EUR"): SavedScholarship => ({ amount, currency, frequency });
export const cost = (frequency: string, values: Partial<SavedCost> = {}): SavedCost =>
  ({ state: "unknown", amount: null, currency: "EUR", frequency, months: null, refundable: null, ...values });
export const paid = (frequency: string, amount: number, values: Partial<SavedCost> = {}) => cost(frequency, { state: "amount", amount, ...values });

const notPaidCost = { state: "not_paid" as const };
const IN_A_HOME = { rent: "month", utilities: "month", deposit: "once", food: "month", transport: "month" };
const EVERYWHERE = {
  arrival_travel: "once", arrival_stay: "once", travel_home: "trip", tuition: "year", university_deposit: "once", entry_fees: "once", service_fees: "semester", materials: "year", insurance: "month",
  official_costs: "year", personal: "month",
};
const unknown = (frequencies: Record<string, string>) => Object.fromEntries(Object.entries(frequencies).map(([name, frequency]) => [name, cost(frequency)]));
/** A new estimate as the contract describes it, with these values instead of its own. */
export const content = (values: Partial<Content> = {}): Content => ({
  university: "", program: "", test_university: null, country: null, housing: "campus", study_months: 10, semesters: 2, trips: null,
  homes: { campus: unknown(IN_A_HOME), off_campus: unknown(IN_A_HOME), home: unknown({ food: "month", transport: "month" }) },
  costs: { ...unknown(EVERYWHERE), arrival_stay: cost("once", notPaidCost) }, extras: [], currency: "EUR", years: 3, scholarship: scholarship(null), ...values,
});
/** The same with these costs, on campus. */
export function withCosts(costs: Record<string, SavedCost>, values: Partial<Content> = {}): Content {
  const made = content(values);
  for (const [name, each] of Object.entries(costs)) (name in IN_A_HOME ? made.homes.campus : made.costs)[name] = each;
  return made;
}
/** The owner's example: 1,000 euros deposit, 650 rent, 200 food, the ticket and the tuition unknown, the rest not paid. */
export const EXAMPLE = withCosts({
  rent: paid("month", 650), deposit: paid("once", 1000), food: paid("month", 200), transport: cost("semester"), utilities: cost("month", notPaidCost),
  arrival_travel: cost("once", notPaidCost), travel_home: cost("trip", notPaidCost), university_deposit: cost("once", notPaidCost), entry_fees: cost("once", notPaidCost), service_fees: cost("semester", notPaidCost),
  materials: cost("year", notPaidCost), insurance: cost("month", notPaidCost), official_costs: cost("year", notPaidCost), personal: cost("month", notPaidCost),
});
/** The contract's example of the periods: 400 rent, 200 food, a trip there of 100 and a tuition of 1,000, without its scholarship. The rest is not paid. */
export const PERIODS_EXAMPLE = withCosts({
  ...EXAMPLE.homes.campus, ...EXAMPLE.costs, rent: paid("month", 400), deposit: cost("once", notPaidCost), transport: cost("month", notPaidCost),
  arrival_travel: paid("once", 100), tuition: paid("year", 1000),
});
/** Every cost is `record`, as after choosing this test university. */
export function fromRecords(id: string): Content {
  const made = content({ test_university: id });
  for (const group of [...Object.values(made.homes), made.costs]) for (const each of Object.values(group)) each.state = "record";
  return made;
}

const NOTHING = { universities: [] as CostUniversity[], records: [] as CostRecord[] };
export type TestData = typeof NOTHING;
export const TEST_DATA: TestData = JSON.parse(readFileSync(path.resolve(__dirname, "../../../backend/data/sample_costs.json"), "utf8"));

// --- The server ---

/** Invented rates, all of one day. */
export const DAILY_RATES: Record<string, { per_euro: number; date: string }> =
  Object.fromEntries(Object.entries({ RON: 5, CHF: 0.95, SEK: 10, HUF: 400 }).map(([currency, per_euro]) => [currency, { per_euro, date: "2027-01-08" }]));

interface Estimate { id: number; content: Content; revision: string; saved_at: string }
export type Tier = "free" | "decision_clarity" | "application_prep" | "guided_support";
/** How many estimates and exports each package has room for. null is no limit. */
const LIMITS: Record<Tier, { estimates: number | null; exports: number | null }> = {
  free: { estimates: 0, exports: 0 }, decision_clarity: { estimates: 3, exports: 3 }, application_prep: { estimates: 10, exports: 10 },
  guided_support: { estimates: null, exports: null },
};
const isFull = (used: number, limit: number | null) => limit !== null && used >= limit;
/** What the account holds, and how the next saves fail. The requests change it as the contract says. */
export const costAccount = {
  canEdit: true, estimates: [] as Estimate[], testData: NOTHING,
  /** Every save fails like this; without a status the connection fails. */
  failure: null as { status?: number } | null,
  limits: LIMITS.decision_clarity,
  /** The keys of the exports that count, and how the next ones fail. */
  exports: [] as string[], exportFailure: null as { status?: number } | null,
  /** The exchange rates that the server has, and how the request for them fails. */
  rates: DAILY_RATES, ratesFailure: null as { status?: number } | null,
};
let lastId = 40;
let revisions = 0;
const version = (value: Content) => ({ content: structuredClone(value), revision: `revision-${++revisions}`, saved_at: "2027-01-10T09:00:00Z" });
const isSame = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, each]) => [key, sorted(each)])) : value;

/** As the server does, refuses a request without the sign-in of the student. */
const asStudent = (failure: (data: string) => { status?: number } | undefined = () => undefined) => ({ data, headers }: InternalAxiosRequestConfig) =>
  (String(headers.Authorization ?? "").startsWith("Bearer ") ? failure(data) : { status: 401 });

/** An estimate in the account, as this student saved it before or another tab does now. */
export function saved(value: Content = content()): Estimate {
  const made = { id: ++lastId, ...version(value) };
  costAccount.estimates.push(made);
  const url = `${ESTIMATES}/${made.id}`;
  const own = () => costAccount.estimates.find(({ id }) => id === made.id);
  server.failures[`PUT ${url}`] = asStudent((data) => {
    if (costAccount.failure) return costAccount.failure;
    const { content: sent, revision } = JSON.parse(data);
    if (!own()) return { status: 404 };
    return isSame(own()!.content, sent) || revision === own()!.revision ? undefined : { status: 409 };
  });
  server.replies[`PUT ${url}`] = () => {
    const { content: sent } = JSON.parse(server.requests(url, "PUT").at(-1)!.data);
    if (!isSame(own()!.content, sent)) changeElsewhere(made.id, sent);
    return structuredClone(own());
  };
  server.failures[`DELETE ${url}`] = asStudent(() => (own() ? undefined : { status: 404 }));
  server.replies[`DELETE ${url}`] = () => {
    costAccount.estimates = costAccount.estimates.filter(({ id }) => id !== made.id);
    return { deleted: true };
  };
  return made;
}
export const changeElsewhere = (id: number, value: Content) => {
  costAccount.estimates = costAccount.estimates.map((each) => (each.id === id ? { id, ...version(value) } : each));
};
/** The account has no estimate, and the server answers. */
export function emptyCosts(tier: Tier = "decision_clarity") {
  Object.assign(costAccount, {
    canEdit: tier !== "free", estimates: [], testData: NOTHING, failure: null, limits: LIMITS[tier], exports: [], exportFailure: null,
    rates: DAILY_RATES, ratesFailure: null,
  });
  server.replies[`GET ${RATES}`] = () => structuredClone({ rates: costAccount.rates });
  server.failures[`GET ${RATES}`] = asStudent(() => costAccount.ratesFailure ?? undefined);
  server.replies[`GET ${COSTS}`] = () => structuredClone({
    can_edit: costAccount.canEdit, limits: costAccount.limits, exports_used: costAccount.exports.length, estimates: costAccount.estimates, test_data: costAccount.canEdit ? costAccount.testData : NOTHING,
  });
  server.failures[`GET ${COSTS}`] = asStudent();
  server.failures[`DELETE ${ESTIMATES}`] = asStudent();
  server.failures[`POST ${ESTIMATES}`] = asStudent(() => costAccount.failure ?? (isFull(costAccount.estimates.length, costAccount.limits.estimates) ? { status: 409 } : undefined));
  server.replies[`POST ${ESTIMATES}`] = () => structuredClone(saved(JSON.parse(server.requests(ESTIMATES, "POST").at(-1)!.data).content));
  server.replies[`DELETE ${ESTIMATES}`] = () => {
    costAccount.estimates = [];
    return { deleted: true };
  };
  server.failures[`POST ${EXPORTS}`] = asStudent((data) => costAccount.exportFailure
    ?? (!costAccount.exports.includes(JSON.parse(data).key) && isFull(costAccount.exports.length, costAccount.limits.exports) ? { status: 409 } : undefined));
  server.replies[`POST ${EXPORTS}`] = () => {
    costAccount.exports = [...new Set([...costAccount.exports, exported().at(-1)!.key])];
    return { used: costAccount.exports.length, limit: costAccount.limits.exports };
  };
}
/** What the page sent for each file. */
export const exported = (): { format: string; key: string }[] => server.requests(EXPORTS, "POST").map(({ data }) => JSON.parse(data));
/** Someone is signed in with this package and has no estimate yet. Call it before opening the site. */
export function signedIn(tier: Tier = "decision_clarity", userId?: number) {
  const hasApplications = tier === "application_prep" || tier === "guided_support";
  signedInWithEntries({ canEdit: hasApplications, userId });
  server.replies[PACKAGE_INFO] = packageInfo(tier, [
    "basic_quiz", ...(tier === "free" ? [] : ["comparison_export", "cost_calculator"]), ...(hasApplications ? ["deadline_timeline"] : []),
  ]);
  emptyCosts(tier);
}
export const startClock = () => clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
/** The content of the only estimate in the account. */
export function savedContent(): Content {
  expect(costAccount.estimates, "estimates in the account").toHaveLength(1);
  return costAccount.estimates[0].content;
}

// --- The page ---

export async function openCalculator(language: Language = "en") {
  const copy = await openSite(CALCULATOR, language);
  await findTitle(language);
  await flush();
  return copy;
}
export const findTitle = (language: Language = "en") => screen.findByRole("heading", { level: 1, name: COST_TEXT[language].title });
/** Starts a new estimate from the list. */
export async function openNew(language: Language = "en") {
  const copy = await openCalculator(language);
  await press(COST_TEXT[language].new);
  await findTotal(language);
  return copy;
}
/** Opens an estimate that the account has, through its link in the list. */
export async function openSaved(value: Content, language: Language = "en") {
  const { id } = saved(value);
  const copy = await openCalculator(language);
  await openFromList(value.program || value.university || value.test_university ? nameOf(value, language) : say(COST_TEXT[language].numbered, { n: 1 }));
  await findTotal(language);
  return { copy, id };
}
const nameOf = ({ program, university, test_university }: Content, language: Language) =>
  [program, university].filter(Boolean).join(", ") || testName(language, Number(test_university!.split("-")[1]));
export const testName = (language: Language, n: number) => say(COST_TEXT[language].testUniversity, { n });

/** A link or a button with this name. */
export async function press(name: string | RegExp) {
  const found = await waitFor(() => {
    const [first] = [...page().queryAllByRole("button", { name }), ...page().queryAllByRole("link", { name })];
    expect(first, `a button or link "${name}"`).toBeDefined();
    return first;
  });
  fireEvent.click(found);
  await flush();
  return found;
}
/** The links of the list, each with the text of its entry. */
export const listed = () => page().queryAllByRole("link").flatMap((link) => {
  const entry = link.closest<HTMLElement>("li, tr, [role=listitem]");
  return entry && !link.closest("nav, footer") && !/^https?:/.test(link.getAttribute("href") ?? "") ? [{ link, text: textOf(entry) }] : [];
});
export async function openFromList(name: string) {
  /** The name may be a part of the link, but "Estimate 1" is not a part of "Estimate 10". */
  const isNamed = (text: string) => text.split(name).slice(1).some((after) => !/^\d/.test(after));
  const link = await waitFor(() => {
    const found = listed().filter((each) => isNamed(textOf(each.link)));
    expect(found, `the estimate "${name}" in the list`).toHaveLength(1);
    return found[0].link;
  });
  fireEvent.click(link);
  await flush();
}

// --- The form ---

type Control = HTMLInputElement & HTMLSelectElement;
/** A label may go on, for example with the name of its cost for a screen reader. */
const startsWith = (label: string) => (name: string) => name.startsWith(label) && !/^\p{L}/u.test(name.slice(label.length));
const CONTROLS = ["textbox", "spinbutton", "combobox", "checkbox"] as const;
export function queryField(label: string, inside: HTMLElement = main()) {
  const found = CONTROLS.flatMap((role) => within(inside).queryAllByRole<Control>(role, { name: startsWith(label) }));
  return found[0] ?? [...within(inside).queryAllByLabelText<Control>(label)].find((each) => each.matches("input, select")) ?? null; // a date has no role
}
export function field(label: string, inside?: HTMLElement) {
  const found = queryField(label, inside);
  expect(found, `the field "${label}"`).not.toBeNull();
  return found!;
}
export const type = (label: string, value: string, inside?: HTMLElement) => fireEvent.change(field(label, inside), { target: { value } });
/** Chooses by the visible text, in a list or among radio buttons. */
export function choose(label: string, option: string, inside: HTMLElement = main()) {
  const select = queryField(label, inside);
  if (select) {
    const found = [...select.options].find((each) => textOf(each).includes(option));
    expect(found, `"${option}" under "${label}"`).toBeDefined();
    fireEvent.change(select, { target: { value: found!.value } });
  } else fireEvent.click(within(within(inside).queryByRole("radiogroup", { name: label }) ?? within(inside).getByRole("group", { name: label })).getByRole("radio", { name: option }));
}
export const optionsOf = (label: string, inside?: HTMLElement) => [...field(label, inside).options].map(textOf);
export const live = (language: Language, housing: keyof typeof texts.en.housing) =>
  fireEvent.click(page().getByRole("radio", { name: COST_TEXT[language].housing[housing] }));

/** The group of a cost, or null when it is not there. An extra has the name that the student gave it. */
export const queryCost = (name: string) => page().queryByRole("group", { name });
export const costGroup = (name: string) => page().getByRole("group", { name });
export const nameOfCost = (language: Language, name: CostName) => COST_TEXT[language].costs[name];
/** Types an amount into a cost, and says how often it is paid. */
export function enter(language: Language, name: CostName, amount: string, frequency?: keyof typeof texts.en.frequencies) {
  const group = costGroup(nameOfCost(language, name));
  type(COST_TEXT[language].amount, amount, group);
  if (frequency) choose(COST_TEXT[language].howOften, COST_TEXT[language].frequencies[frequency], group);
}
export const notPaid = (language: Language, ...names: CostName[]) => names.forEach((name) =>
  fireEvent.click(within(costGroup(nameOfCost(language, name))).getByRole("checkbox", { name: startsWith(COST_TEXT[language].notPaid) })));

// --- The totals ---

export const totalRegion = (language: Language = "en") => page().getByRole("region", { name: COST_TEXT[language].total });
export const findTotal = (language: Language = "en") => waitFor(() => totalRegion(language));
export const PERIODS = ["month", "semester", "year", "degree"] as const;
export type Period = (typeof PERIODS)[number];
/** The name of the total for a period. */
export const periodName = (language: Language, period: Period, years = 3) =>
  (period !== "degree" ? COST_TEXT[language][period] : years === 1 ? COST_TEXT[language].degreeOfOne : say(COST_TEXT[language].degree, { n: years }));
export const periodChoice = (language: Language, period: Period) => page().getByRole("radio", { name: COST_TEXT[language].periods[period] });
/** Shows the cost for this period. */
export function showCost(language: Language, period: Period) {
  if (!(periodChoice(language, period) as HTMLInputElement).checked) fireEvent.click(periodChoice(language, period));
  expect(periodChoice(language, period)).toBeChecked();
}
/** Money as the page writes it in this language, or a range. Another currency than the euro has its code. */
export function money(language: Language, low: string | number, high?: string | number, currency = "EUR") {
  const write = (each: string | number) => {
    const digits = String(each).replace(/\B(?=(\d{3})+$)/g, language === "en" ? "," : ".");
    if (currency !== "EUR") return language === "en" ? `${currency} ${digits}` : `${digits} ${currency}`;
    return language === "en" ? `€${digits}` : `${digits} €`;
  };
  return high === undefined ? write(low) : say(COST_TEXT[language].range, { low: write(low), high: write(high) });
}
export const inLei = (language: Language, amount: number) => money(language, amount, undefined, "RON");
/** With the sign for "at least". */
export const atLeast = (language: Language, amount: number, currency?: string) => say(COST_TEXT[language].atLeast, { amount: money(language, amount, undefined, currency) });
interface Rows { toPay: string; living: string; tuition: string; scholarship: string; start: string; lost: string }
/** Chooses a period, and waits until these amounts stand directly after their names. The scholarship also has a minus. */
export async function expectPeriod(language: Language, period: Period, rows: Partial<Rows>, years = 3) {
  showCost(language, period);
  const { living, costs: { tuition }, scholarship: received, start, lost } = COST_TEXT[language];
  const names: Record<keyof Rows, string> = { toPay: periodName(language, period, years), living, tuition, scholarship: received, start, lost };
  await waitFor(() => {
    const text = textOf(totalRegion(language));
    for (const [row, amount] of Object.entries(rows) as [keyof Rows, string][]) {
      const after = text.split(names[row]).slice(1).map((each) => each.replace(/^[\s:]+/, ""));
      const found = row === "scholarship" ? after.filter((each) => /^[-−–]/.test(each)).map((each) => each.slice(1).trim()) : after;
      expect(found.some((each) => each.startsWith(amount) && !/^\d/.test(each.slice(amount.length))), `"${names[row]}" is ${amount} in: ${text}`).toBe(true);
    }
  });
}
/** What the student pays in each period, before arrival, and in the year if the deposits are lost. Afterwards the page shows one month, as at first. */
export async function expectTotals(language: Language, { start, lost, ...totals }: Partial<Record<Period | "start" | "lost", string>>, years = 3) {
  for (const period of PERIODS) {
    const rows = { ...(totals[period] !== undefined && { toPay: totals[period] }), ...(period === "year" && lost !== undefined && { lost }) };
    if (Object.keys(rows).length) await expectPeriod(language, period, rows, years);
  }
  await expectPeriod(language, "month", start === undefined ? {} : { start });
}
/** The costs that the page names as missing, each once. */
export const missing = (language: Language) =>
  Object.values(COST_TEXT[language].costs).filter((name) => within(totalRegion(language)).queryAllByRole("button", { name }).length > 0);
/** What one way to live costs in the period that is shown, and before arrival. */
export function compared(language: Language, housing: keyof typeof texts.en.housing) {
  const row = page().getAllByRole("row").filter((each) => textOf(each).startsWith(COST_TEXT[language].housing[housing]));
  expect(row, `the row "${housing}"`).toHaveLength(1);
  return within(row[0]).getAllByRole("cell").slice(-2).map(textOf);
}

/** Whether the browser would ask before closing or reloading the tab. */
export function asksBeforeClosing() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
