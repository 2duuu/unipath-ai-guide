/**
 * The signed-in student's applications and dates. In memory only, and forgotten at sign-out.
 * Contract: "Privacy" in docs/decisions/0021-applications-and-deadlines.md
 */
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import * as service from '@/services/applications';
import type { ApplicationDate, DateValues, Entries, NewApplication, ReminderDays } from '@/services/applications';

/** Why a request failed. The page has a text for each; the server's own are not written for students. */
export type Failure = 'signIn' | 'notIncluded' | 'gone' | 'limit' | 'generic';
const FAILURES: Record<number, Failure> = { 401: 'signIn', 403: 'notIncluded', 404: 'gone', 409: 'limit' };

interface State {
  /** Null until they are loaded. */
  entries: Entries | null;
  /** Loading them failed. */
  failure: Failure | null;
  /** The student's latest choice of reminders, until the server has answered. */
  chosenDays: ReminderDays | null;
}

const EMPTY: State = { entries: null, failure: null, chosenDays: null };
const store = createStore<State>(EMPTY);
/** Changes at sign-out. An answer to an earlier request belongs to someone who has left. */
let generation = 0;
/** The generation that is loading. */
let loading: number | null = null;
/** Counts the changes, because entries that were requested before one are out of date. */
let changes = 0;
/** Choices of reminders are sent one after another, so that the last one counts. */
let choices: Promise<unknown> = Promise.resolve();
let lastChoice = 0;

const failureOf = (error: unknown): Failure => (error instanceof ApiError && FAILURES[error.status]) || 'generic';

export const useApplicationsState = () => useStore(store);

export function forgetApplications(): void {
  generation += 1;
  choices = Promise.resolve();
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
    if (asked === generation) store.set({ ...store.get(), entries, failure: null });
  } catch (error) {
    if (asked === generation) store.set({ ...store.get(), failure: failureOf(error) });
  } finally {
    if (loading === asked) loading = null;
  }
}

/** After something else changed them, such as a new package. An answer that is on its way is out of date. */
export function reloadApplications(): void {
  changes += 1;
  void loadApplications();
}

/** Sends a change and shows it once the server has it. Returns why it failed, or null. */
async function change<T>(request: () => Promise<T>, apply: (entries: Entries, answer: T) => Partial<Entries>): Promise<Failure | null> {
  const asked = generation;
  try {
    const answer = await request();
    if (asked !== generation) return null;
    changes += 1;
    const { entries } = store.get();
    if (entries) store.set({ ...store.get(), entries: { ...entries, ...apply(entries, answer) } });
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

/**
 * Adds a program of the catalog, and its deadline if the student gave one. If the program is there already, only the date is sent.
 * Contract: docs/decisions/0023-track-deadline.md
 */
export async function trackProgram(programId: number, deadline: { title: string; date: string } | null): Promise<Failure | 'dateFailed' | null> {
  const find = () => store.get().entries?.applications.find(({ program_id }) => program_id === programId);
  if (!find()) {
    const failure = await addApplication({ program_id: programId });
    if (failure) return failure;
  }
  const added = find();
  // Without it, the student has signed out in the meantime.
  if (!deadline || !added) return null;
  const failure = await addDate({ ...deadline, application_id: added.id, time: null, time_zone: null, note: null });
  return failure ? 'dateFailed' : null;
}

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

/** Shows the choice at once. If it cannot be saved, the one in the account comes back. */
export function chooseReminderDays(days: ReminderDays): Promise<Failure | null> {
  const asked = generation;
  lastChoice += 1;
  const own = lastChoice;
  const isLast = () => asked === generation && own === lastChoice;
  store.set({ ...store.get(), chosenDays: days });
  const saved = choices.then(async () => {
    if (!isLast()) return null;
    const failure = await change(() => service.putReminderDays(days), (_, answer) => answer);
    if (!isLast()) return null;
    store.set({ ...store.get(), chosenDays: null });
    return failure;
  });
  choices = saved;
  return saved;
}
