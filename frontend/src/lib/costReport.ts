/** What the PDF and the Excel file of an estimate say, in the interface language. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import { getCopy, getLanguage } from '@/i18n';
import { COST_GROUPS, NOT_AT_HOME, type Cost, type CostGroup, type Total } from '@/lib/costs';
import { resultOfOnly, splitOf, type SplitGroup } from '@/lib/costSplit';
import { containsInvented, estimateName, inOrder, namesOf, rangeText, unconvertedText } from '@/lib/costText';
import { inputOf, resultOf, type Content } from '@/lib/estimate';
import type { TestData } from '@/services/costs';

export interface ReportCost {
  name: string;
  cost: Cost;
  /** Its part of each total, or null when it is never in it. */
  month: Total | null;
  start: Total | null;
  year: Total | null;
  notes: string[];
}

export function costReport(content: Content, position: number, testData: TestData) {
  const copy = getCopy();
  const { costs: t, format } = copy;
  const { stay, costs, rates, extras } = inputOf(content, testData);
  const result = resultOf(content, testData);
  const nameOf = namesOf(content, testData, copy, getLanguage());
  const groups = Object.keys(COST_GROUPS) as CostGroup[];

  const reportCost = (id: string, cost: Cost): ReportCost => {
    const only = resultOfOnly([id], stay, costs, rates, extras);
    const isDeposit = id === 'deposit' || id === 'university_deposit';
    const isKnown = cost.state === 'amount';
    return {
      name: nameOf(id), cost,
      month: id === 'tuition' || cost.frequency === 'once' ? null : only.month,
      start: id === 'tuition' || cost.frequency === 'trip' ? null : only.start,
      year: isDeposit && cost.refundable !== false ? null : only.yearWithTuition,
      notes: [
        ...(isKnown && cost.records.length ? [t.invented] : []),
        ...(isDeposit && isKnown ? [t.files.back[cost.refundable === null ? 'unknown' : cost.refundable ? 'yes' : 'no']] : []),
        ...(isKnown && only.start.withoutRate.length + only.yearWithTuition.withoutRate.length ? [t.files.noRate] : []),
      ],
    };
  };

  return {
    title: t.files.heading,
    name: estimateName(content, position, testData, copy, getLanguage()),
    facts: [format.date(new Date()), t.files.where(t.place.housing[content.housing]), t.files.months(content.study_months)],
    warning: containsInvented(content, testData) ? t.totals.invented : null,
    totals: [
      [t.totals.month, result.month], [t.totals.start, result.start], [t.totals.year, result.year], [t.totals.tuition, result.tuition],
      [t.totals.withTuition, result.yearWithTuition], ...(result.yearIfDepositsLost ? [[t.totals.lost, result.yearIfDepositsLost]] : []),
    ] as [string, Total][],
    split: splitOf(stay, costs, rates, extras).map((group) => ({ ...group, name: t.groups[group.id] })),
    together: result.yearWithTuition,
    groups: groups.map((group) => ({
      name: t.groups[group],
      costs: [
        ...COST_GROUPS[group].filter((id) => stay.housing !== 'home' || !NOT_AT_HOME.includes(id)).map((id) => reportCost(id, costs[id])),
        ...(group === 'other' ? extras.map(({ id, cost }) => reportCost(id, cost)) : []),
      ],
    })).filter((group) => group.costs.length),
    missing: inOrder([...result.start.missing, ...result.yearWithTuition.missing]).map(nameOf),
    notConverted: unconvertedText(result.yearWithTuition, copy) || unconvertedText(result.start, copy),
    rates: Object.entries(rates).map(([currency, { perEuro, date }]) => t.files.rate(format.exact(perEuro), currency, format.date(date))),
    how: t.totals.howLines,
    notes: t.totals.notes,
  };
}
export type CostReport = ReturnType<typeof costReport>;

/** As the student typed it, or why there is none. */
export function typedAmount({ state, low, high, currency }: Cost): string {
  const copy = getCopy();
  const { files, totals } = copy.costs;
  if (state !== 'amount') return state === 'unknown' ? files.notKnown : files.notPaid;
  const [from, to] = [low, high].map((value) => copy.format.price(value, currency));
  return from === to ? from : totals.range(from, to);
}

/** The part of a cost in a total: nothing for a cost that is unknown, not paid, not converted or never in it. */
export const partText = (cost: Cost, total: Total | null): string =>
  (!total || cost.state !== 'amount' || total.low === null ? '–' : rangeText(total, getCopy()));

export function shareText({ share, total }: Pick<SplitGroup, 'share' | 'total'>): string {
  const { split } = getCopy().costs;
  if (share === null) return split.notKnown;
  return share === 0 && total.high > 0 ? split.under : split.percent(share);
}
