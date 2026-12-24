/**
 * The signed-in student's applications and dates. In memory only, and forgotten at sign-out.
 * Contract: "Privacy" in docs/decisions/0021-applications-and-deadlines.md
 */
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import * as service from '@/services/applications';
import type { ApplicationDate, DateValues, Entries, NewApplication } from '@/services/applications';

/** Why a request failed. The page has a text for each; the server's own are not written for students. */
export type Failure = 'signIn' | 'notIncluded' | 'gone' | 'limit' | 'generic';
const FAILURES: Record<number, Failure> = { 401: 'signIn', 403: 'notIncluded', 404: 'gone', 409: 'limit' };

interface State {
  /** Null until they are loaded. */
  entries: Entries | null;
  /** Loading them failed. */
  failure: Failure | null;
}

const EMPTY: State = { entries: null, failure: null };
const store = createStore<State>(EMPTY);
/** Changes at sign-out. An answer to an earlier request belongs to someone who has left. */
let generation = 0;
/** The generation that is loading. */
let loading: number | null = null;
/** Counts the changes, because entries that were requested before one are out of date. */
let changes = 0;

const failureOf = (error: unknown): Failure => (error instanceof ApiError && FAILURES[error.status]) || 'generic';

export const useApplicationsState = () => useStore(store);

export function forgetApplications(): void {
  generation += 1;
  store.set(EMPTY);
}

export async function loadApplications(): Promise<void> {
  const asked = generation;
  if (loading === asked) return;
  loading = asked;
  try {
    let entries: Entries;
    let before: number;
    do {
      before = changes;
      entries = await service.getEntries();
    } while (asked === generation && before !== changes);
    if (asked === generation) store.set({ entries, failure: null });
  } catch (error) {
    if (asked === generation) store.set({ ...store.get(), failure: failureOf(error) });
  } finally {
    if (loading === asked) loading = null;
  }
}

/** Sends a change and shows it once the server has it. Returns why it failed, or null. */
async function change<T>(request: () => Promise<T>, apply: (entries: Entries, answer: T) => Partial<Entries>): Promise<Failure | null> {
  const asked = generation;
  try {
    const answer = await request();
    if (asked !== generation) return null;
    changes += 1;
    const { entries, failure } = store.get();
    if (entries) store.set({ entries: { ...entries, ...apply(entries, answer) }, failure });
    return null;
  } catch (error) {
    if (asked !== generation) return null;
    const failure = failureOf(error);
    // Another tab may have added or deleted it.
    if (failure === 'gone' || failure === 'limit') void loadApplications();
    return failure;
  }
}

const without = <T extends { id: number }>(items: T[], id: number) => items.filter((item) => item.id !== id);
const withDate = ({ dates }: Entries, date: ApplicationDate) => ({ dates: [...without(dates, date.id), date] });

export const addApplication = (values: NewApplication) =>
  change(() => service.postApplication(values), ({ applications }, added) => ({
    applications: [...without(applications, added.id), added],
  }));

/** Its dates go too. */
export const deleteApplication = (id: number) =>
  change(() => service.removeApplication(id), ({ applications, dates }) => ({
    applications: without(applications, id), dates: dates.filter((date) => date.application_id !== id),
  }));

export const addDate = (values: DateValues) => change(() => service.postDate(values), withDate);

export const changeDate = (id: number, values: DateValues & { done: boolean }) =>
  change(() => service.putDate(id, values), withDate);

export const deleteDate = (id: number) =>
  change(() => service.removeDate(id), ({ dates }) => ({ dates: without(dates, id) }));
