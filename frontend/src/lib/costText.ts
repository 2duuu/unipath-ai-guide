/** The words and amounts of an estimate, for the page and the files. No totals are calculated here. */
import type { Copy, Language } from '@/i18n';
import { COST_IDS, CURRENCIES, type CostId, type Costs, type Currency, type Extra, type Result, type Total } from '@/lib/costs';
import type { Period, PeriodCost } from '@/lib/costPeriod';
import { extraId, isInvented, inputOf, testUniversityOf, type Content } from '@/lib/estimate';
import type { SavedExtra, TestData } from '@/services/costs';

const inLanguage = (language: Language, en: string | null, ro: string | null) => (language === 'ro' ? ro : en) ?? '';

/** "{program}, {university}", what there is of it, or its place in the list. */
export function estimateName(content: Content, position: number, testData: TestData, copy: Copy, language: Language): string {
  const typed = [content.program, content.university].map((text) => text.trim()).filter(Boolean).join(', ');
  const university = testUniversityOf(content, testData);
  return typed || (university && inLanguage(language, university.name_en, university.name_ro)) || copy.costs.numbered(position + 1);
}

export function extraName({ name, from, cost }: SavedExtra, index: number, testData: TestData, copy: Copy, language: Language): string {
  const record = cost.state === 'record' ? testData.records.find(({ id }) => id === from) : undefined;
  return (record ? inLanguage(language, record.label_en, record.label_ro) : name.trim()) || copy.costs.extras.unnamed(index + 1);
}
export const specialName = ({ id }: Extra, testData: TestData, language: Language) => {
  const record = testData.records.find((each) => each.id === id);
  return inLanguage(language, record?.label_en ?? null, record?.label_ro ?? null);
};

/** Names each cost of an estimate by its ID in the calculation. */
export function namesOf(content: Content, testData: TestData, copy: Copy, language: Language) {
  const extras = new Map(content.extras.map((extra, index) => [extraId(index), extraName(extra, index, testData, copy, language)]));
  return (id: string) => copy.costs.names[id as CostId] ?? extras.get(id) ?? '';
}

type Range = Pick<Total, 'low' | 'high'>;
export function rangeText({ low, high }: Range, copy: Copy, currency: Currency): string {
  const [from, to] = [low, high].map((value) => copy.format.money(value, currency));
  return from === to ? from : copy.costs.totals.range(from, to);
}
const inCurrencies = (unconverted: Total['unconverted'], copy: Copy) =>
  unconverted.map(({ currency, ...range }) => rangeText(range, copy, currency)).join(', ');
export const unconvertedText = ({ unconverted }: Total, copy: Copy) => inCurrencies(unconverted, copy);
/** Every amount without a rate: of the year with tuition, and the deposits that are not in it. */
export function allUnconvertedText({ yearWithTuition, deposits }: Result, costs: Costs, copy: Copy): string {
  const all = [yearWithTuition, ...deposits.filter(({ id }) => costs[id].refundable !== false).map(({ total }) => total)].flatMap(({ unconverted }) => unconverted);
  return inCurrencies(CURRENCIES.flatMap((currency) => {
    const same = all.filter((each) => each.currency === currency);
    const sum = (end: 'low' | 'high') => same.reduce((total, each) => total + each[end], 0);
    return same.length ? [{ currency, low: sum('low'), high: sum('high') }] : [];
  }), copy);
}

export function totalText(total: Total, copy: Copy, currency: Currency): string {
  const t = copy.costs.totals;
  if (total.low === null) return unconvertedText(total, copy) || t.none;
  return total.complete ? rangeText(total, copy, currency) : t.atLeast(copy.format.money(total.low, currency));
}

/** Whether an amount needs smaller letters. */
export const isLong = (text: string) => text.length > 10;
export function periodName(period: Period, years: number, copy: Copy): string {
  const { names } = copy.costs.period;
  return period === 'degree' ? names.degree(years) : names[period];
}
/** Whether the scholarship covers all that is known, while something is missing. Then there is no amount: it could be read as 0. */
export const isCovered = ({ toPay, together }: PeriodCost) =>
  toPay !== null && !toPay.complete && together.low !== null && (toPay.low === null || Math.round(toPay.low) === 0);
/** What the student pays, or the cost before a scholarship that cannot be converted. */
export const toPayText = (cost: PeriodCost, copy: Copy, currency: Currency): string =>
  (isCovered(cost) ? copy.costs.period.coveredShort : totalText(cost.toPay ?? cost.together, copy, currency));

/** Each ID once, in the order of the costs and then of the extras. */
export const inOrder = (ids: string[]): string[] => {
  const place = (id: string) => (COST_IDS as readonly string[]).indexOf(id);
  return [...new Set(ids)].sort((a, b) => (place(a) + 1 || 1000) - (place(b) + 1 || 1000));
};

export const containsInvented = (content: Content, testData: TestData) => isInvented(inputOf(content, testData, {}));
