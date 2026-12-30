/** What studying costs. The only place that calculates it. Contract: docs/decisions/0036-cost-calculator.md */

export const CURRENCIES = ['EUR', 'RON', 'GBP', 'CHF', 'SEK', 'DKK', 'NOK', 'PLN', 'CZK', 'HUF', 'ISK'] as const;
export type Currency = (typeof CURRENCIES)[number];
export type Frequency = 'once' | 'month' | 'semester' | 'year' | 'trip';
export type Housing = 'campus' | 'off_campus' | 'home';

export const COST_IDS = [
  'rent', 'utilities', 'deposit', 'food', 'transport', 'arrival_travel', 'arrival_stay', 'travel_home', 'tuition', 'university_deposit', 'entry_fees',
  'service_fees', 'materials', 'insurance', 'official_costs', 'personal',
] as const;
export type CostId = (typeof COST_IDS)[number];

/** How often each cost can be paid. The first is the default. */
export const FREQUENCIES: Record<CostId, readonly Frequency[]> = {
  rent: ['month'],
  utilities: ['month'],
  deposit: ['once'],
  food: ['month'],
  transport: ['month', 'semester', 'year'],
  arrival_travel: ['once'],
  arrival_stay: ['once'],
  travel_home: ['trip'],
  tuition: ['year', 'semester'],
  university_deposit: ['once'],
  entry_fees: ['once'],
  service_fees: ['semester', 'year'],
  materials: ['year', 'semester'],
  insurance: ['month', 'year'],
  official_costs: ['year', 'month', 'once'],
  personal: ['month'],
};

/** How the page and the split put them together. Extras belong to `other`. */
export const COST_GROUPS = {
  home: ['rent', 'utilities', 'deposit'],
  food: ['food'],
  transport: ['transport', 'arrival_travel', 'arrival_stay', 'travel_home'],
  university: ['tuition', 'university_deposit', 'entry_fees', 'service_fees', 'materials'],
  other: ['insurance', 'official_costs', 'personal'],
} as const satisfies Record<string, readonly CostId[]>;
export type CostGroup = keyof typeof COST_GROUPS;

export const NOT_AT_HOME: readonly string[] = ['rent', 'utilities', 'deposit', 'arrival_travel', 'arrival_stay', 'travel_home'] satisfies CostId[];
const DEPOSITS = ['deposit', 'university_deposit'] as const;
export type DepositId = (typeof DEPOSITS)[number];

export interface Stay {
  housing: Housing;
  studyMonths: number;
  semesters: number;
  /** Trips home in the year; null when the student has not said. */
  trips: number | null;
}

export interface Cost {
  state: 'unknown' | 'not_paid' | 'amount';
  /** 0 unless the state is `amount`. */
  low: number;
  high: number;
  currency: Currency;
  frequency: Frequency;
  /** Rent and food: the months billed. null means the months of study. */
  months: number | null;
  /** The two deposits only. null means not stated. */
  refundable: boolean | null;
  /** The records it was filled from; empty when the student typed it. */
  records: string[];
}

export type Costs = Record<CostId, Cost>;
/** A cost with a name of its own. The names stay outside the calculation. */
export interface Extra { id: string; cost: Cost }
export type Rates = Partial<Record<Currency, { perEuro: number; date: string }>>;

export interface Total {
  /** In the chosen currency, not rounded. null when there is nothing to show yet, so that no one reads "at least 0". */
  low: number | null;
  high: number | null;
  missing: string[];
  withoutRate: string[];
  unconverted: { currency: Currency; low: number; high: number }[];
  complete: boolean;
}

export interface Result {
  month: Total;
  start: Total;
  year: Total;
  tuition: Total;
  yearWithTuition: Total;
  deposits: { id: DepositId; total: Total }[];
  yearIfDepositsLost: Total | null;
}

export const unknownCost = (frequency: Frequency): Cost => ({
  state: 'unknown', low: 0, high: 0, currency: 'EUR', frequency, months: null, refundable: null, records: [],
});

/** Most students do not sleep on the way, so this one does not start as missing. */
const startOf = (id: CostId): Cost => ({ ...unknownCost(FREQUENCIES[id][0]), ...(id === 'arrival_stay' && { state: 'not_paid' }) });
export const emptyCosts = () => Object.fromEntries(COST_IDS.map((id) => [id, startOf(id)])) as Costs;

/** How many payments count in a total. */
export type Payments = (cost: Pick<Cost, 'frequency' | 'months'>, stay: Stay) => number;

const inMonth: Payments = ({ frequency }, { semesters, studyMonths, trips }) => ({
  once: 0, month: 1, semester: semesters / studyMonths, year: 1 / studyMonths, trip: (trips ?? 0) / studyMonths,
})[frequency];

const inYear: Payments = ({ frequency, months }, { semesters, studyMonths, trips }) => ({
  once: 1, month: months ?? studyMonths, semester: semesters, year: 1, trip: trips ?? 0,
})[frequency];

const first: Payments = () => 1;

const perEuroOf = (currency: Currency, rates: Rates) => (currency === 'EUR' ? 1 : rates[currency]?.perEuro ?? 0);
/** What one unit of a currency is in another one, or 0 without the rates for it. An amount in the same currency needs none. */
export function rateBetween(from: Currency, to: Currency, rates: Rates): number {
  if (from === to) return 1;
  const [one, other] = [perEuroOf(from, rates), perEuroOf(to, rates)];
  return one > 0 && other > 0 ? other / one : 0;
}

/** Adds up these costs, each as often as `payments` says. */
export function addUp(entries: Extra[], stay: Stay, rates: Rates, currency: Currency, payments: Payments): Total {
  const missing: string[] = [];
  const withoutRate: string[] = [];
  const other = new Map<Currency, { low: number; high: number }>();
  let low = 0;
  let high = 0;
  for (const { id, cost } of entries) {
    const perTrip = cost.frequency === 'trip';
    if (cost.state === 'not_paid' || (perTrip && stay.trips === 0)) continue;
    if (cost.state === 'unknown' || (perTrip && stay.trips === null && cost.high > 0)) {
      missing.push(id);
      continue;
    }
    if (cost.high === 0) continue;
    const count = payments(cost, stay);
    const rate = rateBetween(cost.currency, currency, rates);
    if (rate > 0) {
      low += cost.low * count * rate;
      high += cost.high * count * rate;
    } else {
      withoutRate.push(id);
      const sum = other.get(cost.currency) ?? { low: 0, high: 0 };
      other.set(cost.currency, { low: sum.low + cost.low * count, high: sum.high + cost.high * count });
    }
  }
  const complete = missing.length === 0 && withoutRate.length === 0;
  const nothingYet = high === 0 && !complete;
  return {
    low: nothingYet ? null : low,
    high: nothingYet ? null : high,
    missing,
    withoutRate,
    unconverted: CURRENCIES.filter((currency) => other.has(currency)).map((currency) => ({ currency, ...other.get(currency) })),
    complete,
  };
}

export const isDeposit = (id: string) => (DEPOSITS as readonly string[]).includes(id);
/** The costs of this way to live, and the extras. */
export const countedCosts = (stay: Stay, costs: Costs, extras: Extra[]): Extra[] =>
  [...COST_IDS.filter((id) => stay.housing !== 'home' || !NOT_AT_HOME.includes(id)).map((id) => ({ id, cost: costs[id] })), ...extras];

export function calculate(stay: Stay, costs: Costs, rates: Rates, extras: Extra[] = [], currency: Currency = 'EUR'): Result {
  const entries = countedCosts(stay, costs, extras);
  const isTuition = ({ id }: Extra) => id === 'tuition';
  const total = (chosen: (entry: Extra) => boolean, payments: Payments) => addUp(entries.filter(chosen), stay, rates, currency, payments);

  const inTheYear = (entry: Extra) => !isTuition(entry) && (!isDeposit(entry.id) || entry.cost.refundable === false);
  const deposits = entries.filter((entry) =>
    isDeposit(entry.id) && (entry.cost.state === 'unknown' || (entry.cost.state === 'amount' && entry.cost.high > 0)));
  const mayComeBack = deposits.some(({ cost }) => cost.refundable !== false);

  return {
    month: total((entry) => !isTuition(entry) && entry.cost.frequency !== 'once', inMonth),
    start: total((entry) => !isTuition(entry) && entry.cost.frequency !== 'trip', first),
    year: total(inTheYear, inYear),
    tuition: total(isTuition, inYear),
    yearWithTuition: total((entry) => isTuition(entry) || inTheYear(entry), inYear),
    deposits: deposits.map((entry) => ({ id: entry.id as DepositId, total: addUp([entry], stay, rates, currency, first) })),
    yearIfDepositsLost: mayComeBack ? total((entry) => !isTuition(entry), inYear) : null,
  };
}
