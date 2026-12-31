/** What the cost of a period is made of. Contract: "The split" in docs/decisions/0036-cost-calculator.md */
import { COST_GROUPS, isDeposit, NOT_AT_HOME, type CostGroup, type CostId, type Costs, type Currency, type Extra, type Rates, type Stay, type Total } from '@/lib/costs';
import { totalIn, type Period } from '@/lib/costPeriod';

export interface SplitGroup {
  id: CostGroup;
  /** Its part of the cost of the period. */
  total: Total;
  /** Whole percentages of what is known, which add up to 100. Null when nothing is known. */
  share: number | null;
  costs: { id: string; total: Total }[];
}

const middle = ({ low, high }: Total) => (low + high) / 2;

/** Rounds down, and gives what is left to the largest remainders. */
function sharesOf(amounts: (number | null)[]): (number | null)[] {
  const sum = amounts.reduce((total, amount) => total + (amount ?? 0), 0);
  if (sum === 0) return amounts.map(() => null);
  // Without the noise of floating point, equal remainders are equal.
  const exact = amounts.map((amount) => Number((((amount ?? 0) * 100) / sum).toFixed(9)));
  const shares = exact.map(Math.floor);
  const left = 100 - shares.reduce((total, share) => total + share, 0);
  const byRemainder = exact.map((value, index) => ({ index, rest: value - shares[index] })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder.slice(0, left)) shares[index] += 1;
  return shares.map((share, index) => (amounts[index] === null ? null : share));
}

export function splitOf(
  stay: Stay, costs: Costs, rates: Rates, extras: Extra[] = [], currency: Currency = 'EUR', period: Period = 'year', years = 1,
): SplitGroup[] {
  const isAtHome = stay.housing === 'home';
  const isListed = (id: CostId) => !(isAtHome && NOT_AT_HOME.includes(id))
    && (!isDeposit(id) || costs[id].refundable === false);
  const totalOf = (ids: string[]) => totalIn(period, { stay, costs, rates, extras, currency, years }, (id) => ids.includes(id));
  const groups = (Object.keys(COST_GROUPS) as CostGroup[]).filter((group) => !(isAtHome && group === 'home')).map((id) => {
    const ids: string[] = [...COST_GROUPS[id].filter(isListed), ...(id === 'other' ? extras.map((extra) => extra.id) : [])];
    return { id, total: totalOf(ids), costs: ids.map((each) => ({ id: each, total: totalOf([each]) })) };
  });
  const shares = sharesOf(groups.map(({ total }) => (total.low === null ? null : middle(total))));
  return groups.map((group, index) => ({ ...group, share: shares[index] }));
}
