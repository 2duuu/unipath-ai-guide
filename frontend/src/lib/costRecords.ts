/** The costs of an estimate, filled in from cost records. Contract: "From records to costs" in docs/decisions/0036-cost-calculator.md */
import {
  emptyCosts, FREQUENCIES, unknownCost, type Cost, type CostId, type Costs, type Currency, type Extra, type Frequency, type Housing,
} from '@/lib/costs';

/** The fields of the file, as the server has them. */
export interface CostUniversity {
  id: string;
  name_en: string;
  name_ro: string;
  city: string;
  country: string;
  study_months: number;
  semesters: number;
}

export interface CostRecord {
  id: string;
  scope: 'university' | 'city' | 'country';
  scope_id: string;
  item: string;
  variant: string | null;
  label_en: string | null;
  label_ro: string | null;
  amount_min: number | null;
  amount_max: number | null;
  currency: Currency | null;
  frequency: Frequency | null;
  months_billed: number | null;
  applies_to: string | null;
  compulsory: boolean | null;
  refundable: boolean | null;
  includes: string[] | null;
  basis: string;
  source_url: string | null;
  excerpt: string | null;
  retrieved_at: string | null;
  academic_year: string | null;
  status: 'found' | 'not_published' | 'not_searched';
}

const SPECIAL = 'special';
/** The costs that are the same wherever the student lives. */
const ITEMS: Partial<Record<CostId, string[]>> = {
  transport: ['transport_ticket'],
  tuition: ['tuition'],
  university_deposit: ['university_deposit'],
  entry_fees: ['application_fee', 'enrolment_fee'],
  service_fees: ['student_union_fee', 'service_fee'],
  materials: ['materials'],
  insurance: ['health_insurance'],
  official_costs: ['local_tax', 'visa_fee', 'residence_permit_fee'],
  personal: ['personal'],
};

/** The records of the university, then of its city, then of its country. */
function scopesOf(university: CostUniversity, records: CostRecord[]): CostRecord[][] {
  const ids = { university: university.id, city: university.city, country: university.country };
  return (['university', 'city', 'country'] as const).map((scope) =>
    records.filter((record) => record.scope === scope && record.scope_id === ids[scope]));
}

/** The records of an item in the first scope that found it. More than one are variants, which nobody has chosen between. */
const foundIn = (scopes: CostRecord[][], item: string): CostRecord[] =>
  scopes.map((scope) => scope.filter((record) => record.item === item))
    .find((variants) => variants.some((record) => record.status === 'found')) ?? [];

/** The only record of an item, if it includes something. */
function including(scopes: CostRecord[][], item: string, what: string): CostRecord | undefined {
  const [record, ...others] = foundIn(scopes, item);
  return !others.length && record?.includes?.includes(what) ? record : undefined;
}

function costOf(scopes: CostRecord[][], id: CostId, items: string[]): Cost {
  const unknown = unknownCost(FREQUENCIES[id][0]);
  const found = items.map((item) => foundIn(scopes, item));
  if (found.some((variants) => variants.length !== 1)) return unknown;
  const used = found.flat();
  const paid = used.filter((record) => record.amount_max > 0);
  const { currency, frequency } = paid[0] ?? unknown;
  if (!FREQUENCIES[id].includes(frequency) || paid.some((each) => each.currency !== currency || each.frequency !== frequency)) return unknown;
  return {
    state: 'amount',
    low: paid.reduce((sum, record) => sum + record.amount_min, 0),
    high: paid.reduce((sum, record) => sum + record.amount_max, 0),
    currency,
    frequency,
    months: id === 'rent' || id === 'food' ? used[0].months_billed : null,
    refundable: id === 'deposit' || id === 'university_deposit' ? used[0].refundable : null,
    records: used.map((record) => record.id),
  };
}

/** A cost that another one includes. */
const paidWith = (frequency: Frequency, record: CostRecord): Cost => ({ ...unknownCost(frequency), state: 'not_paid', records: [record.id] });

export function costsFrom(university: CostUniversity, records: CostRecord[], housing: Housing): Costs {
  const scopes = scopesOf(university, records);
  const costs = emptyCosts();
  const fill = (id: CostId, items: string[]) => { costs[id] = costOf(scopes, id, items); };

  for (const [id, items] of Object.entries(ITEMS)) fill(id as CostId, items);
  const withTicket = ITEMS.service_fees.map((item) => including(scopes, item, 'transport_ticket')).find(Boolean);
  if (withTicket) costs.transport = paidWith(costs.transport.frequency, withTicket);
  if (housing === 'home') return costs;

  const onCampus = housing === 'campus';
  const rent = onCampus ? 'campus_rent' : 'private_rent';
  fill('rent', [rent]);
  fill('deposit', [onCampus ? 'campus_deposit' : 'private_deposit']);
  fill('arrival_travel', ['arrival_travel']);
  // Without any record it stays as it starts.
  if (scopes.flat().some(({ item }) => item === 'arrival_stay')) fill('arrival_stay', ['arrival_stay']);
  fill('travel_home', ['travel_home']);
  const withUtilities = including(scopes, rent, 'utilities');
  if (withUtilities && costs.rent.state === 'amount') costs.utilities = paidWith(costs.utilities.frequency, withUtilities);
  const mealPlans = onCampus ? foundIn(scopes, 'meal_plan') : [];
  const hasToTakeIt = mealPlans.length > 1 || mealPlans.some((plan) => plan.compulsory && plan.amount_max > 0);
  fill('food', [hasToTakeIt ? 'meal_plan' : 'food']);
  return costs;
}

/** The special costs of the place. Their names are in the records. */
export function extrasFrom(university: CostUniversity, records: CostRecord[]): Extra[] {
  const own = new Set(scopesOf(university, records).flat());
  return records.filter((record) => own.has(record) && record.item === SPECIAL).map((record) => ({
    id: record.id,
    cost: record.status !== 'found' ? unknownCost('year') : {
      ...unknownCost(record.frequency), state: 'amount', low: record.amount_min, high: record.amount_max, currency: record.currency, records: [record.id],
    },
  }));
}
