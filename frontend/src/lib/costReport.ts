/** What the PDF and the Excel file of an estimate say, in the interface language. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import { getCopy, getLanguage, type Copy } from '@/i18n';
import { calculate, COST_GROUPS, COST_IDS, isDeposit, NOT_AT_HOME, type Cost, type CostGroup, type Costs, type Currency, type Rates, type Total } from '@/lib/costs';
import { costFor, PERIODS, totalIn } from '@/lib/costPeriod';
import { splitOf, type SplitGroup } from '@/lib/costSplit';
import { allUnconvertedText, containsInvented, estimateName, inOrder, isCovered, namesOf, periodName, rangeText, toPayText, totalText } from '@/lib/costText';
import { inputOf, usedRates, type Content } from '@/lib/estimate';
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

export interface ReportTotal {
  name: string;
  text: string;
  /** null when it is only text. */
  total: Total | null;
  /** A number that is no total. */
  value?: number;
}

export function costReport(content: Content, position: number, testData: TestData, allRates: Rates) {
  const copy = getCopy();
  const { costs: t, format } = copy;
  const input = inputOf(content, testData, allRates);
  const { stay, costs, rates, extras, currency } = input;
  const result = calculate(stay, costs, rates, extras, currency);
  const year = costFor('year', input);
  const { scholarship } = input;
  const nameOf = namesOf(content, testData, copy, getLanguage());
  const groups = Object.keys(COST_GROUPS) as CostGroup[];

  const startOf = (id: string) => calculate(
    stay, Object.fromEntries(COST_IDS.map((each) => [each, each === id ? costs[each] : { ...costs[each], state: 'not_paid' }])) as Costs, rates,
    extras.filter((each) => each.id === id), currency,
  ).start;
  const reportCost = (id: string, cost: Cost): ReportCost => {
    const only = { month: totalIn('month', input, (each) => each === id), start: startOf(id), year: totalIn('year', input, (each) => each === id) };
    const isPaidBack = isDeposit(id);
    const isKnown = cost.state === 'amount';
    return {
      name: nameOf(id), cost,
      month: cost.frequency === 'once' ? null : only.month,
      start: id === 'tuition' || cost.frequency === 'trip' ? null : only.start,
      year: isPaidBack && cost.refundable !== false ? null : only.year,
      notes: [
        ...(isKnown && cost.records.length ? [t.invented] : []),
        ...(isPaidBack && isKnown ? [t.files.back[cost.refundable === null ? 'unknown' : cost.refundable ? 'yes' : 'no']] : []),
        ...(isKnown && only.start.withoutRate.length + only.year.withoutRate.length ? [t.files.noRate] : []),
      ],
    };
  };

  const amount = (total: Total | null, given: string): ReportTotal => ({ name: given, total, text: totalText(total, copy, currency) });
  const totals: ReportTotal[] = [
    ...PERIODS.map((period) => {
      const cost = costFor(period, input);
      return { name: periodName(period, content.years, copy), total: isCovered(cost) ? null : cost.toPay ?? cost.together, text: toPayText(cost, copy, currency) };
    }),
    amount(result.start, t.totals.start),
    amount(result.tuition, t.totals.tuition),
  ];
  const received = year.scholarship ? year.scholarship : null;
  if (received) totals.push({ name: t.scholarship.title, total: null, text: `−${format.money(received, currency)}`, value: -received });
  if (year.ifDepositsLost) totals.push(amount(year.ifDepositsLost, t.totals.lost));
  const isPartOnly = [...totals.map(({ total }) => total), year.together].some((total) => total && !total.complete && total.low !== null);

  return {
    /** The files are made a moment later, when the language may be another one. */
    copy,
    language: getLanguage(),
    currency,
    title: t.files.heading,
    name: estimateName(content, position, testData, copy, getLanguage()),
    facts: [format.date(new Date()), t.files.where(t.place.housing[content.housing]), t.files.months(content.study_months)],
    warning: containsInvented(content, testData) ? t.totals.invented : null,
    totals,
    split: splitOf(stay, costs, rates, extras, currency).map((group) => ({ ...group, name: t.groups[group.id] })),
    together: year.together,
    /** After the split, when there is a scholarship. */
    afterSplit: received ? totals.filter(({ name }) => name === t.scholarship.title).concat({ ...totals[PERIODS.indexOf('year')], name: t.split.youPay }) : [],
    scholarship: year.scholarship === null ? t.scholarship.apart
      : scholarship.amount ? t.files.afterScholarship(format.price(scholarship.amount, scholarship.currency), t.fields.frequencies[scholarship.frequency]) : null,
    groups: groups.map((group) => ({
      name: t.groups[group],
      costs: [
        ...COST_GROUPS[group].filter((id) => stay.housing !== 'home' || !NOT_AT_HOME.includes(id)).map((id) => reportCost(id, costs[id])),
        ...(group === 'other' ? extras.map(({ id, cost }) => reportCost(id, cost)) : []),
      ],
    })).filter((group) => group.costs.length),
    missing: inOrder([...result.start.missing, ...result.yearWithTuition.missing]).map(nameOf),
    notConverted: allUnconvertedText(result, costs, copy),
    rates: usedRates(input).map((each) => t.files.rate(format.exact(rates[each].perEuro), each, format.date(rates[each].date))),
    how: t.totals.howLines,
    notes: [...(isPartOnly ? [t.totals.means] : []), ...t.totals.notes],
  };
}
export type CostReport = ReturnType<typeof costReport>;

/** As the student typed it, or why there is none. */
export function typedAmount({ state, low, high, currency }: Cost, copy: Copy): string {
  const { files, totals } = copy.costs;
  if (state !== 'amount') return state === 'unknown' ? files.notKnown : files.notPaid;
  const [from, to] = [low, high].map((value) => copy.format.price(value, currency));
  return from === to ? from : totals.range(from, to);
}

/** The part of a cost in a total: nothing for a cost that is unknown, not paid, not converted or never in it. */
export const partText = (cost: Cost, total: Total | null, copy: Copy, currency: Currency): string =>
  (!total || cost.state !== 'amount' || total.low === null ? '–' : rangeText(total, copy, currency));

export function shareText({ share, total }: Pick<SplitGroup, 'share' | 'total'>, copy: Copy): string {
  const { split } = copy.costs;
  if (share === null) return split.notKnown;
  return share === 0 && total.high > 0 ? split.under : split.percent(share);
}
