/** The student's estimates in the cost calculator. Contract: "API" in docs/decisions/0036-cost-calculator.md */
import api, { handleApiError } from '@/services/api';
import type { CostRecord, CostUniversity } from '@/lib/costRecords';
import type { Scholarship } from '@/lib/costPeriod';
import type { CostId, Currency, Frequency, Housing, Rates } from '@/lib/costs';

export const COUNTRIES = ['DE', 'AT', 'RO', 'NL', 'FR', 'IT', 'DK', 'GB', 'other'] as const;
export type Country = (typeof COUNTRIES)[number];

export interface SavedCost {
  /** `record`: from the test university, which has the amount. */
  state: 'unknown' | 'not_paid' | 'amount' | 'record';
  amount: number | null;
  currency: Currency;
  frequency: Frequency;
  months: number | null;
  refundable: boolean | null;
}
export type HomeCostId = 'rent' | 'utilities' | 'deposit' | 'food' | 'transport';
/** At home, only food and transport are there. */
export type HomeCosts = Partial<Record<HomeCostId, SavedCost>>;
export interface SavedExtra {
  name: string;
  /** What it was added from: `<country>/<id>`, the ID of a record, or null when the student typed it. */
  from: string | null;
  cost: SavedCost;
}
export interface EstimateContent {
  university: string;
  program: string;
  test_university: string | null;
  country: Country | null;
  housing: Housing;
  study_months: number;
  semesters: number;
  trips: number | null;
  homes: Record<Housing, HomeCosts>;
  costs: Record<Exclude<CostId, HomeCostId>, SavedCost>;
  extras: SavedExtra[];
  /** Of the totals. */
  currency: Currency;
  /** Of the whole degree. */
  years: number;
  scholarship: Scholarship;
}
export interface Estimate {
  id: number;
  content: EstimateContent;
  /** Changes at each save. */
  revision: string;
  saved_at: string;
}
export interface TestData {
  universities: CostUniversity[];
  records: CostRecord[];
}
export interface CostsAnswer {
  /** Whether the package has the calculator. */
  can_edit: boolean;
  /** Of the package now. null: unlimited. */
  limits: Record<'estimates' | 'exports', number | null>;
  /** Files, over all packages. */
  exports_used: number;
  estimates: Estimate[];
  /** Empty when the test data is off. */
  test_data: TestData;
}

type Headers = Record<string, string>;
const request = async <T>(method: 'get' | 'put' | 'post' | 'delete', url: string, headers: Headers, data?: object): Promise<T> => {
  try {
    return (await api.request<T>({ method, url, data, headers })).data;
  } catch (error) {
    return handleApiError(error);
  }
};

export type FileFormat = 'pdf' | 'xlsx';
/** Counts one file. The same key counts once. */
export const postExport = (format: FileFormat, key: string, headers: Headers) =>
  request<{ used: number; limit: number | null }>('post', '/api/costs/exports', headers, { format, key });

/** The daily rates of the European Central Bank. */
export async function getExchangeRates(headers: Headers): Promise<Rates> {
  const { rates } = await request<{ rates: Record<string, { per_euro: number; date: string }> }>('get', '/api/costs/rates', headers);
  return Object.fromEntries(Object.entries(rates).map(([currency, { per_euro: perEuro, date }]) => [currency, { perEuro, date }]));
}

const ESTIMATES = '/api/costs/estimates';
export const getCosts = (headers: Headers) => request<CostsAnswer>('get', '/api/costs', headers);
export const postEstimate = (content: EstimateContent, headers: Headers) => request<Estimate>('post', ESTIMATES, headers, { content });
export const putEstimate = (id: number, content: EstimateContent, revision: string, headers: Headers) =>
  request<Estimate>('put', `${ESTIMATES}/${id}`, headers, { content, revision });
export const removeEstimate = (id: number, headers: Headers) => request<unknown>('delete', `${ESTIMATES}/${id}`, headers);
export const removeEstimates = (headers: Headers) => request<unknown>('delete', ESTIMATES, headers);
