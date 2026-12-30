/**
 * The student's saved estimates. They save by themselves, stay in memory only, and are forgotten at sign-out.
 * Contract: "Saving" in docs/decisions/0036-cost-calculator.md
 */
import type { Period } from '@/lib/costPeriod';
import type { Rates } from '@/lib/costs';
import { createStore, useStore } from '@/lib/store';
import { ApiError, authHeaders } from '@/services/api';
import {
  getCosts, getExchangeRates, postEstimate, postExport, putEstimate, removeEstimate, removeEstimates,
  type CostsAnswer, type Estimate, type EstimateContent, type FileFormat, type TestData,
} from '@/services/costs';

/** Why a request failed. `gone`: the estimate was deleted elsewhere. `full`: the package has no room for another one. */
export type CostFailure = 'signIn' | 'notIncluded' | 'gone' | 'full' | 'generic';
const FAILURES: Record<number, CostFailure> = { 401: 'signIn', 403: 'notIncluded', 404: 'gone' };
const statusOf = (error: unknown) => (error instanceof ApiError ? error.status ?? 0 : 0);
const failureOf = (error: unknown): CostFailure => FAILURES[statusOf(error)] ?? 'generic';

export interface EstimateState {
  id: number;
  /** On the page. */
  content: EstimateContent;
  /** What stands in the fields for numbers, by the name of the field, also when it is no number. */
  typed: Record<string, string>;
  /** What the account has, as far as this tab knows. */
  saved: Estimate;
  /** Something was changed since the page was opened. */
  isTouched: boolean;
  failure: CostFailure | null;
  /** The account's version, if another tab changed it while this one has unsaved changes. */
  conflict: Estimate | null;
}

export interface CostsState {
  /** Null until it is loaded. */
  canEdit: boolean | null;
  estimates: EstimateState[];
  limits: CostsAnswer['limits'];
  exportsUsed: number;
  testData: TestData;
  rates: Rates;
  /** Whether they were asked for and an answer came, good or bad. */
  areRatesKnown: boolean;
  /** What the totals are shown for. Not saved. */
  period: Period;
  /** Loading failed. */
  failure: CostFailure | null;
  /** The last deletion failed. */
  deletionFailure: CostFailure | null;
}

/** One student's visit. After it has ended, its last saves go on without anyone seeing them. */
interface Session {
  state: CostsState;
  headers: Record<string, string>;
  hasEnded: boolean;
  isLoading: boolean;
  isLoadingRates: boolean;
  timers: Map<number, ReturnType<typeof setTimeout>>;
  running: Map<number, Promise<void>>;
  /** When the oldest unsent change was made. */
  waitingSince: Map<number, number>;
  /** Counts the finished changes in the account, because an answer that was asked for before one is out of date. */
  changes: number;
  tries: number;
}

const WAIT = 1000;
/** Someone who types without a break is saved this often. */
const MAX_WAIT = 1800;
const RETRIES = [3000, 10_000, 20_000, 28_000];

const newSession = (): Session => ({
  state: {
    canEdit: null, estimates: [], limits: { estimates: null, exports: null }, exportsUsed: 0,
    testData: { universities: [], records: [] }, rates: {}, areRatesKnown: false, period: 'month', failure: null, deletionFailure: null,
  },
  headers: {}, hasEnded: false, isLoading: false, isLoadingRates: false, timers: new Map(), running: new Map(), waitingSince: new Map(), changes: 0, tries: 0,
});
let session = newSession();
const store = createStore<CostsState>(session.state);
export const useCosts = () => useStore(store);

function update(own: Session, change: Partial<CostsState>) {
  own.state = { ...own.state, ...change };
  if (!own.hasEnded) store.set(own.state);
}
const find = (own: Session, id: number) => own.state.estimates.find((each) => each.id === id);
const updateOne = (own: Session, id: number, change: Partial<EstimateState>) =>
  update(own, { estimates: own.state.estimates.map((each) => (each.id === id ? { ...each, ...change } : each)) });

/** The sign-in of now, or the last one that this visit had. */
function headersOf(own: Session) {
  if (!own.hasEnded) own.headers = authHeaders();
  return own.headers;
}

const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, each]) => [key, sorted(each)]) : value);
const isSame = (one: EstimateContent, other: EstimateContent) => one === other || JSON.stringify(sorted(one)) === JSON.stringify(sorted(other));

const opened = (saved: Estimate): EstimateState =>
  ({ id: saved.id, content: saved.content, typed: {}, saved, isTouched: false, failure: null, conflict: null });
export const isUnsaved = ({ content, saved }: EstimateState) => !isSame(content, saved.content);
const unsaved = (own: Session) => own.state.estimates.filter(isUnsaved);
/** Unsaved changes that do not save by themselves soon. */
export const isEstimateAtRisk = () => unsaved(session).some(({ failure, conflict }) => failure || conflict);

function plan(own: Session, id: number, delay: number) {
  clearTimeout(own.timers.get(id));
  own.timers.set(id, setTimeout(() => void save(own, id), delay));
}

/** Sends the newest version, one request at a time. */
function save(own: Session, id: number): Promise<void> {
  clearTimeout(own.timers.get(id));
  const running = own.running.get(id);
  if (running) return running; // it looks for newer changes at its end
  const current = find(own, id);
  if (!current || current.conflict || current.failure === 'gone' || !isUnsaved(current)) return Promise.resolve();
  const request = send(own, current).finally(() => {
    own.running.delete(id);
    const after = find(own, id);
    if (!after || after.failure || after.conflict || !isUnsaved(after)) return;
    if (own.hasEnded) void save(own, id);
    else plan(own, id, WAIT / 2);
  });
  own.running.set(id, request);
  return request;
}

async function send(own: Session, { id, content, saved }: EstimateState) {
  own.waitingSince.delete(id);
  try {
    const answer = await putEstimate(id, content, saved.revision, headersOf(own));
    own.changes += 1;
    own.tries = 0;
    updateOne(own, id, { saved: answer, failure: null });
  } catch (error) {
    if (own.hasEnded) return updateOne(own, id, { failure: 'generic' }); // no more tries
    if (statusOf(error) === 409) return findOther(own, id);
    failed(own, id, failureOf(error));
  }
}

function failed(own: Session, id: number, failure: CostFailure) {
  updateOne(own, id, { failure });
  if (failure !== 'generic') return; // another try cannot help before the student does something
  plan(own, id, RETRIES[Math.min(own.tries, RETRIES.length - 1)]);
  own.tries += 1;
}

/** It was changed elsewhere: asks for that version. */
async function findOther(own: Session, id: number) {
  try {
    const { estimates } = await getCosts(headersOf(own));
    if (!own.hasEnded) receive(own, id, estimates.find((each) => each.id === id));
  } catch (error) {
    if (!own.hasEnded) failed(own, id, failureOf(error));
  }
}

/** Takes the account's version, or keeps it beside unsaved changes. */
function receive(own: Session, id: number, other: Estimate | undefined) {
  const current = find(own, id);
  if (!current) return;
  if (!other) return isUnsaved(current) ? updateOne(own, id, { failure: 'gone', conflict: null }) : drop(own, [id]);
  if (current.saved.revision === other.revision) return;
  if (!isUnsaved(current)) return updateOne(own, id, { ...opened(other), isTouched: current.isTouched });
  if (isSame(current.content, other.content)) return updateOne(own, id, { saved: other, conflict: null, failure: null });
  updateOne(own, id, { conflict: other, failure: null });
}

function drop(own: Session, ids: number[]) {
  for (const id of ids) {
    clearTimeout(own.timers.get(id));
    own.waitingSince.delete(id);
  }
  update(own, { estimates: own.state.estimates.filter(({ id }) => !ids.includes(id)) });
}

/** Loads what the account has, and sends again what could not be saved. */
export async function loadCosts(): Promise<void> {
  const own = session;
  listen();
  if (own.isLoading) return;
  own.isLoading = true;
  const { changes } = own;
  try {
    const answer = await getCosts(headersOf(own));
    if (own.hasEnded) return;
    if (own.changes === changes && !own.running.size) {
      const known = own.state.estimates.map(({ id }) => id);
      update(own, {
        estimates: [...own.state.estimates, ...answer.estimates.filter(({ id }) => !known.includes(id)).map(opened)].sort((a, b) => a.id - b.id),
      });
      for (const id of known) receive(own, id, answer.estimates.find((each) => each.id === id));
    }
    update(own, { canEdit: answer.can_edit, limits: answer.limits, exportsUsed: answer.exports_used, testData: answer.test_data, failure: null });
    if (answer.can_edit) retryCosts();
  } catch (error) {
    if (!own.hasEnded) update(own, { failure: failureOf(error) });
  } finally {
    own.isLoading = false;
  }
}

export const choosePeriod = (period: Period) => update(session, { period });

/** Asks for the exchange rates of today. Without an answer the last ones stay. */
export async function loadRates(): Promise<void> {
  const own = session;
  if (own.isLoadingRates) return;
  own.isLoadingRates = true;
  try {
    update(own, { rates: await getExchangeRates(headersOf(own)) });
  } catch {
    // The page says it where an amount needs one.
  } finally {
    own.isLoadingRates = false;
    update(own, { areRatesKnown: true });
  }
}

/** Makes an estimate in the account. The ID, or why it failed. */
export async function createEstimate(content: EstimateContent): Promise<{ id: number } | { failure: CostFailure | null }> {
  const own = session;
  try {
    const saved = await postEstimate(content, headersOf(own));
    if (own.hasEnded) return { failure: null };
    own.changes += 1;
    update(own, { estimates: [...own.state.estimates, opened(saved)], deletionFailure: null });
    return { id: saved.id };
  } catch (error) {
    if (own.hasEnded) return { failure: null };
    if (statusOf(error) !== 409) return { failure: failureOf(error) };
    void loadCosts(); // another tab has made some
    return { failure: 'full' };
  }
}

export type Typed = Record<string, string>;
export function writeEstimate(id: number, content: EstimateContent, retype: (typed: Typed) => Typed = (typed) => typed): void {
  const own = session;
  headersOf(own);
  const before = find(own, id);
  if (!before) return;
  updateOne(own, id, { content, typed: retype(before.typed), isTouched: true });
  const current = find(own, id);
  if (current.conflict || current.failure === 'gone' || !isUnsaved(current)) return;
  const now = Date.now();
  const since = own.waitingSince.get(id) ?? now;
  own.waitingSince.set(id, since);
  plan(own, id, Math.max(0, Math.min(WAIT, since + MAX_WAIT - now))); // after a failure this is also the next try
}

/** Saves now what waits for its turn. */
export function saveCostsNow(): void {
  for (const { id, failure } of unsaved(session)) if (!failure || failure === 'generic') void save(session, id);
}
export function retryCosts(): void {
  for (const { id } of unsaved(session)) void save(session, id);
}

/** The student's choice between two versions. */
export function chooseEstimate(id: number, version: 'own' | 'other'): void {
  const current = find(session, id);
  if (!current?.conflict) return;
  const { conflict } = current;
  updateOne(session, id, version === 'own' ? { conflict: null, saved: conflict } : { ...opened(conflict), isTouched: true });
  void save(session, id);
}

/** Deletes one, or all without an ID. Whether it worked. */
export async function deleteEstimates(id?: number): Promise<boolean> {
  const own = session;
  const ids = id === undefined ? own.state.estimates.map((each) => each.id) : [id];
  for (const each of ids) clearTimeout(own.timers.get(each));
  update(own, { deletionFailure: null });
  try {
    await Promise.all(ids.map((each) => own.running.get(each)));
    for (const each of ids) clearTimeout(own.timers.get(each)); // a finished save can plan the next one
    await (id === undefined ? removeEstimates(headersOf(own)) : removeEstimate(id, headersOf(own)));
  } catch (error) {
    if (own.hasEnded) return false;
    if (failureOf(error) !== 'gone') {
      update(own, { deletionFailure: failureOf(error) });
      for (const each of unsaved(own)) plan(own, each.id, WAIT);
      return false;
    }
  }
  if (own.hasEnded) return false;
  own.changes += 1;
  drop(own, ids);
  return true;
}

/** Asks for one more file. null when it is allowed; `full` when none is left. */
async function count(own: Session, format: FileFormat, key: string): Promise<CostFailure | null> {
  if (own.hasEnded) return 'signIn';
  try {
    const { used, limit } = await postExport(format, key, headersOf(own));
    update(own, { exportsUsed: used, limits: { ...own.state.limits, exports: limit } });
    return own.hasEnded ? 'signIn' : null;
  } catch (error) {
    if (statusOf(error) !== 409) return failureOf(error);
    update(own, { exportsUsed: Math.max(own.state.exportsUsed, own.state.limits.exports ?? 0) }); // another tab used the last one
    void loadCosts();
    return 'full';
  }
}

/** Counts files for the student of now, also when somebody else signs in while a file is made. */
export function exportCounter() {
  const own = session;
  return (format: FileFormat, key: string) => count(own, format, key);
}

/** At sign-out: what is not saved is sent once more, and nothing stays on the device. */
export function forgetCosts(): void {
  const own = session;
  own.hasEnded = true;
  own.timers.forEach((timer) => clearTimeout(timer));
  for (const { id, failure } of unsaved(own)) if (!failure || failure === 'generic') void save(own, id);
  session = newSession();
  store.set(session.state);
}

let isListening = false;
function listen() {
  if (isListening) return;
  isListening = true;
  window.addEventListener('online', saveCostsNow);
  window.addEventListener('beforeunload', (event) => {
    if (unsaved(session).length) event.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveCostsNow();
  });
}
