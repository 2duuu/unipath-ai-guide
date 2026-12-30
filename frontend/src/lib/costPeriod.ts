/** What studying costs in a month, a semester, a year or the whole degree. Contract: "The period and the scholarship" in docs/decisions/0036-cost-calculator.md */
import { addUp, countedCosts, isDeposit, rateBetween, type Costs, type Currency, type Extra, type Payments, type Rates, type Stay, type Total } from '@/lib/costs';

export const PERIODS = ['month', 'semester', 'year', 'degree'] as const;
export type Period = (typeof PERIODS)[number];

export interface Scholarship {
  /** null or 0: none. */
  amount: number | null;
  currency: Currency;
  frequency: 'month' | 'semester' | 'year' | 'once';
}
export interface PeriodInput {
  stay: Stay;
  costs: Costs;
  rates: Rates;
  extras: Extra[];
  /** Of the totals. */
  currency: Currency;
  /** Of the whole degree. */
  years: number;
  scholarship: Scholarship;
}
export interface PeriodCost {
  living: Total;
  tuition: Total;
  together: Total;
  /** null when it cannot be converted. */
  scholarship: number | null;
  /** After the scholarship. null when that cannot be converted. */
  toPay: Total | null;
  ifDepositsLost: Total | null;
}

const paymentsIn = (period: Period, years: number): Payments => ({ frequency, months }, { studyMonths, semesters, trips }) => {
  const isLong = period === 'year' || period === 'degree';
  if (frequency === 'once') return isLong ? 1 : 0;
  if (period === 'month' && frequency === 'month') return 1;
  const inYear = { month: months ?? studyMonths, semester: semesters, year: 1, trip: trips ?? 0 }[frequency];
  return { month: inYear / studyMonths, semester: inYear / semesters, year: inYear, degree: inYear * years }[period];
};

type Paid = Omit<PeriodInput, 'scholarship'>;
/** The chosen costs that count in the period: a deposit only when it is not paid back, unless all of them are wanted. */
function totalOf(period: Period, { stay, costs, rates, extras, currency, years }: Paid, isChosen: (id: string) => boolean, withDeposits = false): Total {
  const isShort = period === 'month' || period === 'semester';
  const chosen = countedCosts(stay, costs, extras).filter(({ id, cost }) =>
    isChosen(id) && !(isShort && cost.frequency === 'once') && (withDeposits || !isDeposit(id) || cost.refundable === false));
  return addUp(chosen, stay, rates, currency, paymentsIn(period, years));
}
export const totalIn = (period: Period, input: Paid, isChosen: (id: string) => boolean = () => true) => totalOf(period, input, isChosen);

/** What is left, never below 0, and nothing at all instead of "at least 0". */
function less(total: Total, amount: number): Total {
  if (total.low === null) return total;
  // Without the noise of floating point, what is exactly covered leaves nothing.
  const [low, high] = [total.low, total.high].map((value) => Math.max(0, Number((value - amount).toFixed(9))));
  return high === 0 && !total.complete ? { ...total, low: null, high: null } : { ...total, low, high };
}

export function costFor(period: Period, input: PeriodInput): PeriodCost {
  const { stay, costs, extras, currency, rates, scholarship: { amount, currency: paidIn, frequency } } = input;
  const together = totalIn(period, input);
  const payments = paymentsIn(period, input.years)({ frequency, months: null }, stay);
  const rate = rateBetween(paidIn, currency, rates);
  const scholarship = !amount || payments === 0 ? 0 : rate > 0 ? amount * payments * rate : null;
  const after = (total: Total) => (scholarship ? less(total, scholarship) : total);
  const mayComeBack = countedCosts(stay, costs, extras).some(({ id, cost }) =>
    isDeposit(id) && cost.refundable !== false && (cost.state === 'unknown' || cost.high > 0));
  return {
    living: totalIn(period, input, (id) => id !== 'tuition'),
    tuition: totalIn(period, input, (id) => id === 'tuition'),
    together,
    scholarship,
    toPay: scholarship === null ? null : after(together),
    ifDepositsLost: mayComeBack && (period === 'year' || period === 'degree') ? after(totalOf(period, input, () => true, true)) : null,
  };
}
