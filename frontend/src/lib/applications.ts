/**
 * The signed-in student's applications, dates and documents. In memory only, and forgotten at sign-out.
 * Contracts: "Privacy" in docs/decisions/0021-applications-and-deadlines.md and 0024
 */
import { useMemo } from 'react';
import { createStore, useStore } from '@/lib/store';
import { forgetApplication } from '@/lib/training';
import { ApiError } from '@/services/api';
import * as service from '@/services/applications';
import type {
  ApplicationDate, ApplicationDocument, DateValues, DocumentStatus, DocumentValues, Entries, NewApplication, NewDocuments, ReminderDays,
} from '@/services/applications';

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
  /** The same for the status of documents, by ID. */
  chosenStatus: Record<number, DocumentStatus>;
}

const EMPTY: State = { entries: null, failure: null, chosenDays: null, chosenStatus: {} };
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
/** Changes of documents are sent one after another too, so that a status and an edit do not undo each other. */
let documentChanges: Promise<unknown> = Promise.resolve();
const lastStatusChoice = new Map<number, number>();

const failureOf = (error: unknown): Failure => (error instanceof ApiError && FAILURES[error.status]) || 'generic';

/** With the student's latest choices, also before the server has them. */
export function useApplicationsState(): State {
  const state = useStore(store);
  return useMemo(() => {
    const { entries, chosenStatus } = state;
    if (!entries || !Object.keys(chosenStatus).length) return state;
    const documents = entries.documents.map((document) => ({ ...document, status: chosenStatus[document.id] ?? document.status }));
    return { ...state, entries: { ...entries, documents } };
  }, [state]);
}

export function forgetApplications(): void {
  generation += 1;
  choices = Promise.resolve();
  documentChanges = Promise.resolve();
  lastStatusChoice.clear();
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

/** Its dates, documents, letter and request for a recommendation letter go too. */
export async function deleteApplication(id: number): Promise<Failure | null> {
  const failure = await change(() => service.removeApplication(id), ({ applications, dates, documents, letters, recommendations }) => ({
    applications: without(applications, id),
    dates: dates.filter((date) => date.application_id !== id),
    documents: documents.filter((document) => document.application_id !== id),
    letters: letters?.filter((letter) => letter !== id),
    recommendations: recommendations?.filter((each) => each !== id),
  }));
  if (!failure) forgetApplication(id);
  return failure;
}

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

/** Sends a change of documents once the earlier ones are answered. */
function inTurn(send: () => Promise<Failure | null>): Promise<Failure | null> {
  const asked = generation;
  const sent = documentChanges.then(() => (asked === generation ? send() : null));
  documentChanges = sent;
  return sent;
}

/** In the order in which they were added, which a change does not alter. */
const withDocuments = ({ documents }: Entries, changed: ApplicationDocument[]) => ({
  documents: [...documents.filter(({ id }) => !changed.some((each) => each.id === id)), ...changed].sort((a, b) => a.id - b.id),
});

export const addDocuments = (values: NewDocuments) =>
  inTurn(() => change(() => service.postDocuments(values), (entries, added) => withDocuments(entries, added.documents)));

export const changeDocument = (id: number, values: DocumentValues) =>
  inTurn(() => change(() => service.putDocument(id, values), (entries, changed) => withDocuments(entries, [changed])));

export const deleteDocument = (id: number) =>
  inTurn(() => change(() => service.removeDocument(id), ({ documents }) => ({ documents: without(documents, id) })));

/** Shows the choice at once. The last of several counts. If it cannot be saved, the status in the account comes back. */
export function chooseStatus(id: number, status: DocumentStatus): Promise<Failure | null> {
  const own = (lastStatusChoice.get(id) ?? 0) + 1;
  lastStatusChoice.set(id, own);
  const isLast = () => lastStatusChoice.get(id) === own;
  store.set({ ...store.get(), chosenStatus: { ...store.get().chosenStatus, [id]: status } });
  return inTurn(async () => {
    const asked = generation;
    if (!isLast()) return null;
    const document = store.get().entries?.documents.find((each) => each.id === id);
    // Everything else as the account has it now.
    const failure: Failure | null = document
      ? await change(
        () => service.putDocument(id, {
          ...(document.kind ? { kind: document.kind } : { name: document.name ?? '' }), status, due_date: document.due_date, note: document.note,
        }),
        (entries, changed) => withDocuments(entries, [changed]),
      )
      : 'gone';
    if (asked !== generation || !isLast()) return null;
    const { [id]: _, ...others } = store.get().chosenStatus;
    store.set({ ...store.get(), chosenStatus: others });
    return failure;
  });
}
