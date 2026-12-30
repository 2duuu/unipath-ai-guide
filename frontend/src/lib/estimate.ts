/** What the browser makes of a saved estimate. Contract: "The estimate in the browser" in docs/decisions/0036-cost-calculator.md */
import { costsFrom, extrasFrom, type CostUniversity } from '@/lib/costRecords';
import {
  calculate, COST_IDS, emptyCosts, FREQUENCIES, unknownCost, type Cost, type CostId, type Costs, type Currency, type Extra, type Frequency, type Housing, type Rates,
  type Result, type Stay,
} from '@/lib/costs';
import type { EstimateContent, HomeCostId, HomeCosts, SavedCost, SavedExtra, TestData } from '@/services/costs';

export type Content = EstimateContent;
const HOME_COSTS = ['rent', 'utilities', 'deposit', 'food', 'transport'] as const satisfies readonly HomeCostId[];
/** These are the same wherever the student lives. */
const isHomeCost = (id: CostId): id is HomeCostId => (HOME_COSTS as readonly CostId[]).includes(id);
const atHome = (id: HomeCostId) => id === 'food' || id === 'transport';

export const newCost = (frequency: Frequency, state: SavedCost['state'] = 'unknown'): SavedCost =>
  ({ state, amount: null, currency: 'EUR', frequency, months: null, refundable: null });

/** As in a new estimate. */
const startCost = (id: CostId) => newCost(FREQUENCIES[id][0], emptyCosts()[id].state as 'unknown' | 'not_paid');

/** Every cost, made by `make`, in the groups of a saved estimate. */
function groups(make: (id: CostId, housing: Housing | null) => SavedCost): Pick<Content, 'homes' | 'costs'> {
  const home = (housing: Housing, ids: readonly HomeCostId[]) => Object.fromEntries(ids.map((id) => [id, make(id, housing)])) as HomeCosts;
  return {
    homes: { campus: home('campus', HOME_COSTS), off_campus: home('off_campus', HOME_COSTS), home: home('home', HOME_COSTS.filter(atHome)) },
    costs: Object.fromEntries(COST_IDS.filter((id) => !isHomeCost(id)).map((id) => [id, make(id, null)])) as Content['costs'],
  };
}

export const emptyContent = (): Content => ({
  university: '', program: '', test_university: null, country: null, housing: 'campus', study_months: 10, semesters: 2, trips: null,
  ...groups(startCost), extras: [], rates: {},
});

/** The saved cost for this way to live, or undefined when it is not paid there. */
export const savedCost = ({ homes, costs }: Content, id: CostId, housing: Housing): SavedCost | undefined =>
  (isHomeCost(id) ? homes[housing][id] : costs[id]);

export const withCost = (content: Content, id: CostId, cost: SavedCost): Content => (isHomeCost(id)
  ? { ...content, homes: { ...content.homes, [content.housing]: { ...content.homes[content.housing], [id]: cost } } }
  : { ...content, costs: { ...content.costs, [id]: cost } });

const typedCost = ({ state, amount, currency, frequency, months, refundable }: SavedCost): Cost => ({
  ...unknownCost(frequency), currency, months, refundable, state: state === 'record' ? 'unknown' : state, low: amount ?? 0, high: amount ?? 0,
});

export const testUniversityOf = (content: Content, { universities }: TestData): CostUniversity | undefined =>
  universities.find(({ id }) => id === content.test_university);

/** The special costs of the test university's place. */
export function specialsOf(content: Content, testData: TestData): Extra[] {
  const university = testUniversityOf(content, testData);
  return university ? extrasFrom(university, testData.records) : [];
}

export interface CostInput {
  stay: Stay;
  costs: Costs;
  rates: Rates;
  extras: Extra[];
}
export const extraId = (index: number) => `extra-${index}`;

/** The cost of an extra, or undefined when it came from test data that is not there any more. */
export const extraCost = ({ from, cost }: SavedExtra, specials: Extra[]): Cost | undefined =>
  (cost.state === 'record' ? specials.find(({ id }) => id === from)?.cost : typedCost(cost));

/** What `calculate` needs. */
export function inputOf(content: Content, testData: TestData, housing: Housing = content.housing): CostInput {
  const university = testUniversityOf(content, testData);
  const fromRecords = university && costsFrom(university, testData.records, housing);
  const costs = emptyCosts();
  for (const id of COST_IDS) {
    const saved = savedCost(content, id, housing);
    if (saved?.state !== 'record') costs[id] = saved ? typedCost(saved) : costs[id];
    else if (fromRecords) costs[id] = fromRecords[id];
  }
  const specials = specialsOf(content, testData);
  return {
    stay: { housing, studyMonths: content.study_months, semesters: content.semesters, trips: content.trips },
    costs,
    rates: Object.fromEntries(Object.entries(content.rates).map(([currency, { per_euro: perEuro, date }]) => [currency, { perEuro, date }])),
    extras: content.extras.flatMap((extra, index) => {
      const cost = extraCost(extra, specials);
      return cost ? [{ id: extraId(index), cost }] : [];
    }),
  };
}

export function resultOf(content: Content, testData: TestData, housing?: Housing): Result {
  const { stay, costs, rates, extras } = inputOf(content, testData, housing);
  return calculate(stay, costs, rates, extras);
}

/** Takes every cost from this test university, or with null removes everything that came from one. */
export function withTestUniversity(content: Content, university: CostUniversity | null): Content {
  if (university) {
    return {
      ...content, ...groups((id) => newCost(FREQUENCIES[id][0], 'record')), test_university: university.id, university: '', program: '', country: null,
      study_months: university.study_months, semesters: university.semesters,
    };
  }
  return {
    ...content,
    ...groups((id, housing) => {
      const saved = savedCost(content, id, housing ?? content.housing);
      return !saved || saved.state === 'record' ? startCost(id) : saved;
    }),
    test_university: null,
    extras: content.extras.filter(({ cost }) => cost.state !== 'record'),
  };
}

/** The currencies other than the euro that the counted costs have. */
export const currenciesIn = ({ costs, extras }: CostInput): Currency[] =>
  [...new Set([...Object.values(costs), ...extras.map(({ cost }) => cost)].filter(({ state }) => state === 'amount').map(({ currency }) => currency))]
    .filter((currency) => currency !== 'EUR').sort();

/** Whether an amount of the test university counts. */
export const isInvented = ({ costs, extras }: CostInput): boolean =>
  [...Object.values(costs), ...extras.map(({ cost }) => cost)].some(({ state, records }) => state === 'amount' && records.length > 0);
