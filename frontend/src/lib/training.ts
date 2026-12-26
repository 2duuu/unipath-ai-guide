/**
 * What the signed-in student writes in the training. It saves by itself, stays in memory only, and is forgotten at sign-out.
 * Contract: "Saving" and "Privacy" in docs/decisions/0028-cv-and-letter-training.md, and 0029
 */
import { type CvTexts, emptyContent, FIELDS, isBlank, isSame, tidied } from '@/lib/cv';
import { createStore, useStore } from '@/lib/store';
import { ApiError, authHeaders } from '@/services/api';
import { CV_PARTS, CV_TEXTS, getTraining, putCvPart, removeCv, type Content, type CvPart, type CvSection, type Entry, type Layout, type SavedPart, type Training } from '@/services/training';

/** Why a request failed. */
export type TrainingFailure = 'signIn' | 'notIncluded' | 'generic';
const FAILURES: Record<number, TrainingFailure> = { 401: 'signIn', 403: 'notIncluded' };
const failureOf = (error: unknown): TrainingFailure => (error instanceof ApiError && FAILURES[error.status ?? 0]) || 'generic';

interface PartState {
  /** On the page, with blank entries that are never sent. */
  text: Content;
  /** What the account has, as far as this tab knows. */
  saved: SavedPart | null;
  /** Something was typed since the page was opened, so that its state is worth showing. */
  isTouched: boolean;
  /** Why the last save failed. */
  failure: TrainingFailure | null;
  /** The account's version, if another tab changed the part while this one has unsaved text. Its content is null if it was deleted. */
  conflict: { other: SavedPart | null } | null;
}

export interface TrainingState {
  /** Null until it is loaded. */
  canEdit: boolean | null;
  /** The AI service that can rephrase. */
  rephrase: Training['rephrase'];
  /** Loading failed. */
  failure: TrainingFailure | null;
  isDeleting: boolean;
  /** Why the last deletion failed. */
  deletionFailure: TrainingFailure | null;
  cv: Record<CvPart, PartState>;
}

/** One student's visit. After it has ended, its last saves go on without anyone seeing them. */
interface Session {
  state: TrainingState;
  headers: Record<string, string>;
  hasEnded: boolean;
  isLoading: boolean;
  timers: Partial<Record<CvPart, ReturnType<typeof setTimeout>>>;
  /** When the oldest unsent change of a part was made. */
  waitingSince: Partial<Record<CvPart, number>>;
  running: Partial<Record<CvPart, Promise<void>>>;
  /** Counts the finished saves, because an answer that was asked for before one is out of date. */
  saves: Record<CvPart, number>;
  /** While the CV is being deleted, nothing is saved. */
  deletion: Promise<TrainingFailure | null> | null;
  /** Counts the failures in a row. */
  tries: number;
}

const WAIT = 1000;
/** Someone who types without a break is saved this often. */
const MAX_WAIT = 5000;
const RETRIES = [3000, 10_000, 20_000, 30_000];

const forParts = <T>(make: (part: CvPart) => T) => Object.fromEntries(CV_PARTS.map((part) => [part, make(part)])) as Record<CvPart, T>;
const newPart = (part: CvPart): PartState => ({ text: emptyContent(part), saved: null, isTouched: false, failure: null, conflict: null });
const newSession = (): Session => ({
  state: { canEdit: null, rephrase: null, failure: null, isDeleting: false, deletionFailure: null, cv: forParts(newPart) },
  headers: {}, hasEnded: false, isLoading: false, timers: {}, waitingSince: {}, running: {}, saves: forParts(() => 0), deletion: null, tries: 0,
});

let session = newSession();
const store = createStore<TrainingState>(session.state);
export const useTraining = () => useStore(store);

function update(own: Session, change: Partial<TrainingState>) {
  own.state = { ...own.state, ...change };
  if (!own.hasEnded) store.set(own.state);
}
const updatePart = (own: Session, part: CvPart, change: Partial<PartState>) =>
  update(own, { cv: { ...own.state.cv, [part]: { ...own.state.cv[part], ...change } } });

/** The sign-in of now, or the last one that this visit had. */
function headersOf(own: Session) {
  if (!own.hasEnded) own.headers = authHeaders();
  return own.headers;
}

const savedContent = (part: CvPart, saved: SavedPart | null) => saved?.content ?? emptyContent(part);
export const isUnsaved = (part: CvPart, { text, saved }: PartState) => !isSame(part, text, savedContent(part, saved));
export const textsOf = (state: TrainingState) => Object.fromEntries(CV_TEXTS.map((part) => [part, state.cv[part].text])) as CvTexts;
export const layoutOf = (state: TrainingState) => state.cv.layout.text as Layout;
const unsavedParts = (own: Session) => CV_PARTS.filter((part) => isUnsaved(part, own.state.cv[part]));
export const hasUnsaved = (state: TrainingState) => CV_PARTS.some((part) => isUnsaved(part, state.cv[part]));
/** Unsaved text that does not save by itself soon. */
export const isAtRisk = () => unsavedParts(session).some((part) => session.state.cv[part].failure || session.state.cv[part].conflict);

/** Without a sign-in or the package, another try fails too. */
const canHelp = (own: Session, part: CvPart) => [null, 'generic'].includes(own.state.cv[part].failure);

function plan(own: Session, part: CvPart, delay: number) {
  clearTimeout(own.timers[part]);
  own.timers[part] = setTimeout(() => void save(own, part), delay);
}

/** Sends the newest text of a part, one request at a time. */
function save(own: Session, part: CvPart): Promise<void> {
  clearTimeout(own.timers[part]);
  const running = own.running[part];
  if (running) return running; // it looks for newer text at its end
  if (own.deletion || own.state.cv[part].conflict || !isUnsaved(part, own.state.cv[part])) return Promise.resolve();
  const request = send(own, part).finally(() => {
    delete own.running[part];
    const { failure, conflict } = own.state.cv[part];
    if (!failure && !conflict && isUnsaved(part, own.state.cv[part])) {
      if (own.hasEnded) void save(own, part);
      else plan(own, part, WAIT / 2);
    }
  });
  own.running[part] = request;
  return request;
}

async function send(own: Session, part: CvPart) {
  const { text, saved } = own.state.cv[part];
  delete own.waitingSince[part];
  try {
    const answer = await putCvPart(part, tidied(part, text), saved?.revision ?? null, headersOf(own));
    own.saves[part] += 1;
    own.tries = 0;
    updatePart(own, part, { saved: answer, failure: null });
  } catch (error) {
    if (own.hasEnded) {
      // No more tries, except for text that was typed after this one.
      const isNewer = own.state.cv[part].text !== text && failureOf(error) === 'generic' && !(error instanceof ApiError && error.status === 409);
      return updatePart(own, part, { failure: isNewer ? null : 'generic' });
    }
    if (error instanceof ApiError && error.status === 409) return findOther(own, part);
    failed(own, part, failureOf(error));
  }
}

function failed(own: Session, part: CvPart, failure: TrainingFailure) {
  updatePart(own, part, { failure });
  if (failure !== 'generic') return; // it cannot help before the student does something
  plan(own, part, RETRIES[Math.min(own.tries, RETRIES.length - 1)]);
  own.tries += 1;
}

/** The part was changed elsewhere: asks for that version. */
async function findOther(own: Session, part: CvPart) {
  try {
    const other = (await getTraining(headersOf(own))).cv[part] ?? null;
    if (!own.hasEnded) receive(own, part, other);
  } catch (error) {
    if (!own.hasEnded) failed(own, part, failureOf(error));
  }
}

/** Takes the account's version, or keeps it beside unsaved text. */
function receive(own: Session, part: CvPart, other: SavedPart | null) {
  const current = own.state.cv[part];
  const isKnown = (current.saved?.revision ?? null) === (other?.revision ?? null);
  if (isKnown) return;
  if (!isUnsaved(part, current)) return updatePart(own, part, { saved: other, text: savedContent(part, other), conflict: null, failure: null });
  if (isSame(part, current.text, savedContent(part, other))) return updatePart(own, part, { saved: other, conflict: null, failure: null });
  updatePart(own, part, { conflict: { other }, failure: null });
}

/** Loads what the account has, and sends again what could not be saved. */
export async function loadTraining(): Promise<void> {
  const own = session;
  listen();
  if (own.isLoading) return;
  own.isLoading = true;
  const saves = { ...own.saves };
  try {
    const training = await getTraining(headersOf(own));
    if (own.hasEnded) return;
    update(own, { canEdit: training.can_edit, rephrase: training.rephrase ?? null, failure: null });
    for (const part of CV_PARTS) {
      if (saves[part] === own.saves[part] && !own.running[part] && !own.deletion) receive(own, part, training.cv[part] ?? null);
    }
    if (training.can_edit) retryTraining();
  } catch (error) {
    if (!own.hasEnded) update(own, { failure: failureOf(error) });
  } finally {
    own.isLoading = false;
  }
}

export function writePart(part: CvPart, text: Content): void {
  const own = session;
  headersOf(own);
  updatePart(own, part, { text, isTouched: true });
  const current = own.state.cv[part];
  if (current.conflict || !isUnsaved(part, current)) return;
  const now = Date.now();
  const since = (own.waitingSince[part] ??= now);
  // After a failure this is also the next try.
  plan(own, part, Math.max(0, Math.min(WAIT, since + MAX_WAIT - now)));
}

/** Drops the blank entries, which are never sent. */
export function tidyPart(part: CvPart): void {
  const { text } = session.state.cv[part];
  const next = tidied(part, text);
  if (JSON.stringify(next) !== JSON.stringify(text)) updatePart(session, part, { text: next });
}

/** The entry that is open, and what in it gets the focus: a field, or the button that moves it up. */
export interface Opened {
  index: number;
  focus: string | null;
}
/** Opens an entry of what was saved so far. Blank ones go away when they are closed. */
export function openedAt(section: CvSection, content: Entry[], index: number, field = FIELDS[section][0]): Opened {
  tidyPart(section);
  return { index: index - content.slice(0, index).filter(isBlank).length, focus: field };
}

/** Saves now what waits for its turn, for example before the student goes to another step. */
export function saveNow(): void {
  for (const part of unsavedParts(session)) if (canHelp(session, part)) void save(session, part);
}
export function retryTraining(): void {
  for (const part of unsavedParts(session)) void save(session, part);
}

/** The student's choice between two versions of a part. */
export function chooseVersion(part: CvPart, version: 'own' | 'other'): void {
  const { conflict, text } = session.state.cv[part];
  if (!conflict) return;
  updatePart(session, part, {
    conflict: null, saved: conflict.other, isTouched: true, text: version === 'own' ? text : savedContent(part, conflict.other),
  });
  void save(session, part);
}

/** Deletes the CV as it was at this moment. What is typed meanwhile stays, and is saved afterwards. */
export function deleteCv(): Promise<TrainingFailure | null> {
  const own = session;
  if (own.deletion) return own.deletion;
  update(own, { isDeleting: true, deletionFailure: null });
  own.deletion = remove(own).then((failure) => {
    own.deletion = null;
    update(own, { isDeleting: false, deletionFailure: failure });
    for (const part of unsavedParts(own)) {
      if (own.hasEnded) void save(own, part);
      else plan(own, part, WAIT);
    }
    return failure;
  });
  return own.deletion;
}

async function remove(own: Session): Promise<TrainingFailure | null> {
  const before = forParts((part) => own.state.cv[part].text);
  await Promise.all(Object.values(own.running));
  try {
    await removeCv(headersOf(own));
  } catch (error) {
    return own.hasEnded ? null : failureOf(error);
  }
  const { cv } = own.state;
  for (const part of CV_PARTS) own.saves[part] += 1;
  update(own, {
    cv: forParts((part) => (isSame(part, cv[part].text, before[part]) ? newPart(part) : { ...newPart(part), text: cv[part].text, isTouched: true })),
  });
  return null;
}

/** At sign-out: what is not saved is sent once more, and nothing stays on the device. */
export function forgetTraining(): void {
  const own = session;
  own.hasEnded = true;
  for (const part of CV_PARTS) clearTimeout(own.timers[part]);
  for (const part of unsavedParts(own)) if (canHelp(own, part)) void save(own, part);
  session = newSession();
  store.set(session.state);
}

let isListening = false;
function listen() {
  if (isListening) return;
  isListening = true;
  window.addEventListener('online', () => {
    for (const part of unsavedParts(session)) if (session.state.cv[part].failure === 'generic') void save(session, part);
  });
  window.addEventListener('beforeunload', (event) => {
    if (unsavedParts(session).length) event.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
}
