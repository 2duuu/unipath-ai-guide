/**
 * What the signed-in student writes in the training. It saves by itself, stays in memory only, and is forgotten at sign-out.
 * Contract: "Saving" and "Privacy" in docs/decisions/0028-cv-and-letter-training.md, 0029, 0033 and 0034
 */
import { type CvTexts, emptyContent, FIELDS, isBlank, isSame, tidied } from '@/lib/cv';
import { emptyLetterPart, forLetterParts, tidiedLetterPart, type LetterContents } from '@/lib/letter';
import { emptyRecommendationPart, tidiedRecommendationPart } from '@/lib/recommendation';
import { createStore, useStore } from '@/lib/store';
import { ApiError, authHeaders } from '@/services/api';
import {
  copyLetter, CV_PARTS, CV_TEXTS, getTraining, LETTER_PARTS, putCvPart, putLetterPart, putRecommendationPart,
  RECOMMENDATION_PARTS, removeCv, removeLetter, removeRecommendation,
  type Content, type CvPart, type CvSection, type Entry, type Layout, type LetterPart, type Recommendation, type RecommendationPart, type SavedPart, type Training,
} from '@/services/training';

/** What belongs to an application: the motivation letter and the help with the recommendation letter. No part of one has the name of one of the other. */
const APPLICATION_PARTS = [...LETTER_PARTS, ...RECOMMENDATION_PARTS] as const;
export type ApplicationPart = (typeof APPLICATION_PARTS)[number];
export const isRecommendationPart = (part: ApplicationPart): part is RecommendationPart => (RECOMMENDATION_PARTS as readonly string[]).includes(part);
/** A part of the CV, or one that belongs to an application. */
export type Place = CvPart | `${number}/${ApplicationPart}`;
export const letterPlace = (application: number, part: ApplicationPart): Place => `${application}/${part}`;
function inLetter(place: Place): { application: number; part: ApplicationPart } | null {
  const [application, part] = place.split('/');
  return part ? { application: Number(application), part: part as ApplicationPart } : null;
}
const emptyPart = (part: ApplicationPart) => (isRecommendationPart(part) ? emptyRecommendationPart(part) : emptyLetterPart(part));

/** Why a request failed. */
/** `gone`: the application of a letter was deleted. */
export type TrainingFailure = 'signIn' | 'notIncluded' | 'gone' | 'generic';
const FAILURES: Record<number, TrainingFailure> = { 401: 'signIn', 403: 'notIncluded', 404: 'gone' };
const failureOf = (error: unknown): TrainingFailure => (error instanceof ApiError && FAILURES[error.status ?? 0]) || 'generic';

export interface PartState {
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
  /** By the ID of their application, once something is there. */
  letters: Record<number, Record<ApplicationPart, PartState>>;
}

/** One student's visit. After it has ended, its last saves go on without anyone seeing them. */
interface Session {
  state: TrainingState;
  headers: Record<string, string>;
  hasEnded: boolean;
  isLoading: boolean;
  timers: Partial<Record<Place, ReturnType<typeof setTimeout>>>;
  /** When the oldest unsent change of a part was made. */
  waitingSince: Partial<Record<Place, number>>;
  running: Partial<Record<Place, Promise<void>>>;
  /** Counts the finished saves, because an answer that was asked for before one is out of date. */
  saves: Partial<Record<Place, number>>;
  /** While the CV or a letter is being deleted, nothing is saved. */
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
const newLetter = () => Object.fromEntries(APPLICATION_PARTS.map((part): [ApplicationPart, PartState] =>
  [part, { text: emptyPart(part), saved: null, isTouched: false, failure: null, conflict: null }])) as Record<ApplicationPart, PartState>;
const newSession = (): Session => ({
  state: { canEdit: null, rephrase: null, failure: null, isDeleting: false, deletionFailure: null, cv: forParts(newPart), letters: {} },
  headers: {}, hasEnded: false, isLoading: false, timers: {}, waitingSince: {}, running: {}, saves: {}, deletion: null, tries: 0,
});

let session = newSession();
const store = createStore<TrainingState>(session.state);
export const useTraining = () => useStore(store);

function update(own: Session, change: Partial<TrainingState>) {
  own.state = { ...own.state, ...change };
  if (!own.hasEnded) store.set(own.state);
}
const NO_LETTER = newLetter();
const partOf = ({ cv, letters }: TrainingState, place: Place): PartState => {
  const letter = inLetter(place);
  return letter ? (letters[letter.application] ?? NO_LETTER)[letter.part] : cv[place as CvPart];
};
function updatePart(own: Session, place: Place, change: Partial<PartState>) {
  const { cv, letters } = own.state;
  const next = { ...partOf(own.state, place), ...change };
  const letter = inLetter(place);
  if (!letter) return update(own, { cv: { ...cv, [place]: next } });
  const { application, part } = letter;
  update(own, { letters: { ...letters, [application]: { ...(letters[application] ?? newLetter()), [part]: next } } });
}
const placesOf = (application: number | string, parts: readonly ApplicationPart[] = APPLICATION_PARTS) => parts.map((part) => letterPlace(Number(application), part));
const allPlaces = ({ letters }: TrainingState): Place[] => [...CV_PARTS, ...Object.keys(letters).flatMap((application) => placesOf(application))];

/** The sign-in of now, or the last one that this visit had. */
function headersOf(own: Session) {
  if (!own.hasEnded) own.headers = authHeaders();
  return own.headers;
}

const savedContent = (place: Place, saved: SavedPart | null) => {
  const letter = inLetter(place);
  return saved?.content ?? (letter ? emptyPart(letter.part) : emptyContent(place as CvPart));
};
const toSend = (place: Place, content: Content) => {
  const letter = inLetter(place);
  if (!letter) return tidied(place as CvPart, content);
  return isRecommendationPart(letter.part) ? tidiedRecommendationPart(letter.part, content) : tidiedLetterPart(letter.part, content);
};
const isSameAt = (place: Place, one: Content, other: Content) =>
  (inLetter(place) ? JSON.stringify(toSend(place, one)) === JSON.stringify(toSend(place, other)) : isSame(place as CvPart, one, other));
export const isUnsaved = (place: Place, { text, saved }: PartState) => !isSameAt(place, text, savedContent(place, saved));
export const textsOf = (state: TrainingState) => Object.fromEntries(CV_TEXTS.map((part) => [part, state.cv[part].text])) as CvTexts;
export const layoutOf = (state: TrainingState) => state.cv.layout.text as Layout;
/** What the student sees of a letter, also of one that was never started. */
export const letterOf = ({ letters }: TrainingState, application: number) =>
  forLetterParts((part) => (letters[application] ?? NO_LETTER)[part].text) as unknown as LetterContents;
export const recommendationOf = ({ letters }: TrainingState, application: number) =>
  Object.fromEntries(RECOMMENDATION_PARTS.map((part) => [part, (letters[application] ?? NO_LETTER)[part].text])) as unknown as Recommendation;
export const partState = partOf;
const isUnsavedAt = (state: TrainingState) => (place: Place) => isUnsaved(place, partOf(state, place));
const unsavedParts = (own: Session) => allPlaces(own.state).filter(isUnsavedAt(own.state));
/** Of the CV, or of these parts of an application. */
export const hasUnsaved = (state: TrainingState, application?: number, parts?: readonly ApplicationPart[]) =>
  (application === undefined ? CV_PARTS : placesOf(application, parts)).some(isUnsavedAt(state));
/** Whether the account has one of these parts of an application. */
export const hasSaved = (state: TrainingState, application: number, parts: readonly ApplicationPart[]) =>
  parts.some((part) => partOf(state, letterPlace(application, part)).saved);
/** What cannot be saved, wherever it is. */
export const problemsOf = (state: TrainingState) => {
  const places = allPlaces(state);
  return {
    failures: places.filter(isUnsavedAt(state)).map((place) => partOf(state, place).failure),
    conflicts: places.filter((place) => partOf(state, place).conflict),
  };
};
/** Unsaved text that does not save by itself soon. */
export const isAtRisk = () => unsavedParts(session).some((part) => partOf(session.state, part).failure || partOf(session.state, part).conflict);

/** Without a sign-in or the package, another try fails too. */
const canHelp = (own: Session, part: Place) => [null, 'generic'].includes(partOf(own.state, part).failure);

function plan(own: Session, part: Place, delay: number) {
  clearTimeout(own.timers[part]);
  own.timers[part] = setTimeout(() => void save(own, part), delay);
}

const savesOf = (own: Session, part: Place) => own.saves[part] ?? 0;
const inAccount = ({ cv, letters, recommendations }: Training, place: Place): SavedPart | null => {
  const letter = inLetter(place);
  if (!letter) return cv[place as CvPart] ?? null;
  const { application, part } = letter;
  return (isRecommendationPart(part) ? recommendations?.[application]?.[part] : letters?.[application]?.[part]) ?? null;
};

/** Sends the newest text of a part, one request at a time. */
function save(own: Session, part: Place): Promise<void> {
  clearTimeout(own.timers[part]);
  const running = own.running[part];
  if (running) return running; // it looks for newer text at its end
  if (own.deletion || partOf(own.state, part).conflict || !isUnsaved(part, partOf(own.state, part))) return Promise.resolve();
  const request = send(own, part).finally(() => {
    delete own.running[part];
    const { failure, conflict } = partOf(own.state, part);
    if (!failure && !conflict && isUnsaved(part, partOf(own.state, part))) {
      if (own.hasEnded) void save(own, part);
      else plan(own, part, WAIT / 2);
    }
  });
  own.running[part] = request;
  return request;
}

async function send(own: Session, part: Place) {
  const { text, saved } = partOf(own.state, part);
  delete own.waitingSince[part];
  try {
    const letter = inLetter(part);
    const content = toSend(part, text);
    const revision = saved?.revision ?? null;
    const answer = await (!letter ? putCvPart(part as CvPart, content, revision, headersOf(own))
      : isRecommendationPart(letter.part) ? putRecommendationPart(letter.application, letter.part, content, revision, headersOf(own))
      : putLetterPart(letter.application, letter.part, content, revision, headersOf(own)));
    own.saves[part] = savesOf(own, part) + 1;
    own.tries = 0;
    updatePart(own, part, { saved: answer, failure: null });
  } catch (error) {
    if (own.hasEnded) {
      // No more tries, except for text that was typed after this one.
      const isNewer = partOf(own.state, part).text !== text && failureOf(error) === 'generic' && !(error instanceof ApiError && error.status === 409);
      return updatePart(own, part, { failure: isNewer ? null : 'generic' });
    }
    if (error instanceof ApiError && error.status === 409) return findOther(own, part);
    failed(own, part, failureOf(error));
  }
}

function failed(own: Session, part: Place, failure: TrainingFailure) {
  updatePart(own, part, { failure });
  if (failure !== 'generic') return; // it cannot help before the student does something
  plan(own, part, RETRIES[Math.min(own.tries, RETRIES.length - 1)]);
  own.tries += 1;
}

/** The part was changed elsewhere: asks for that version. */
async function findOther(own: Session, part: Place) {
  try {
    const other = inAccount(await getTraining(headersOf(own)), part);
    if (!own.hasEnded) receive(own, part, other);
  } catch (error) {
    if (!own.hasEnded) failed(own, part, failureOf(error));
  }
}

/** Takes the account's version, or keeps it beside unsaved text. */
function receive(own: Session, part: Place, other: SavedPart | null) {
  const current = partOf(own.state, part);
  const isKnown = (current.saved?.revision ?? null) === (other?.revision ?? null);
  if (isKnown || (current.failure === 'gone' && !other)) return; // a deleted application has no other version
  if (!isUnsaved(part, current)) return updatePart(own, part, { saved: other, text: savedContent(part, other), conflict: null, failure: null });
  if (isSameAt(part, current.text, savedContent(part, other))) return updatePart(own, part, { saved: other, conflict: null, failure: null });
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
    const letters = [...Object.keys(training.letters ?? {}), ...Object.keys(training.recommendations ?? {})].flatMap((application) => placesOf(application));
    for (const part of new Set([...allPlaces(own.state), ...letters])) {
      if ((saves[part] ?? 0) === savesOf(own, part) && !own.running[part] && !own.deletion) receive(own, part, inAccount(training, part));
    }
    if (training.can_edit) retryTraining();
  } catch (error) {
    if (!own.hasEnded) update(own, { failure: failureOf(error) });
  } finally {
    own.isLoading = false;
  }
}

export function writePart(part: Place, text: Content): void {
  const own = session;
  headersOf(own);
  updatePart(own, part, { text, isTouched: true });
  const current = partOf(own.state, part);
  if (current.conflict || current.failure === 'gone' || !isUnsaved(part, current)) return;
  const now = Date.now();
  const since = (own.waitingSince[part] ??= now);
  // After a failure this is also the next try.
  plan(own, part, Math.max(0, Math.min(WAIT, since + MAX_WAIT - now)));
}

/** Drops the blank entries, which are never sent. */
export function tidyPart(part: CvPart): void {
  const { text } = partOf(session.state, part);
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

/** Tells whether the visit of the student who was here at the call still goes on. */
export function thisVisit(): () => boolean {
  const own = session;
  return () => own === session && !own.hasEnded;
}

/** Saves now what waits for its turn, for example before the student goes to another step. */
export function saveNow(): void {
  for (const part of unsavedParts(session)) if (canHelp(session, part)) void save(session, part);
}
export function retryTraining(): void {
  for (const part of unsavedParts(session)) if (partOf(session.state, part).failure !== 'gone') void save(session, part);
}

/** The student's choice between two versions of a part. */
export function chooseVersion(part: Place, version: 'own' | 'other'): void {
  const { conflict, text } = partOf(session.state, part);
  if (!conflict) return;
  updatePart(session, part, {
    conflict: null, saved: conflict.other, isTouched: true, text: version === 'own' ? text : savedContent(part, conflict.other),
  });
  void save(session, part);
}

/** Deletes the CV as it was at this moment. What is typed meanwhile stays, and is saved afterwards. */
export const deleteCv = () => deleteParts([...CV_PARTS], removeCv);
/** Deletes a letter with its history, in the same way. */
export const deleteLetter = (application: number) => deleteParts(placesOf(application, LETTER_PARTS), (headers) => removeLetter(application, headers));
/** Deletes the help with a recommendation letter: the teacher, the fact sheet, the message and the draft. */
export const deleteRecommendation = (application: number) =>
  deleteParts(placesOf(application, RECOMMENDATION_PARTS), (headers) => removeRecommendation(application, headers));

function deleteParts(places: Place[], request: (headers: Record<string, string>) => Promise<unknown>): Promise<TrainingFailure | null> {
  const own = session;
  if (own.deletion) return own.deletion;
  update(own, { isDeleting: true, deletionFailure: null });
  own.deletion = remove(own, places, request).then((failure) => {
    own.deletion = null;
    update(own, { isDeleting: false, deletionFailure: failure });
    for (const part of unsavedParts(own)) {
      if (own.hasEnded) void save(own, part);
      else if (canHelp(own, part)) plan(own, part, WAIT);
    }
    return failure;
  });
  return own.deletion;
}

async function remove(own: Session, places: Place[], request: (headers: Record<string, string>) => Promise<unknown>): Promise<TrainingFailure | null> {
  const before = new Map(places.map((place) => [place, partOf(own.state, place).text]));
  await Promise.all(places.map((place) => own.running[place]));
  try {
    await request(headersOf(own));
  } catch (error) {
    return own.hasEnded ? null : failureOf(error);
  }
  for (const place of places) {
    own.saves[place] = savesOf(own, place) + 1;
    const { text } = partOf(own.state, place);
    const isNewer = !isSameAt(place, text, before.get(place) ?? text);
    updatePart(own, place, { text: isNewer ? text : savedContent(place, null), saved: null, isTouched: isNewer, failure: null, conflict: null });
  }
  return null;
}

/** Fills a letter that is still empty from another one, as the account has it. */
export async function startFrom(application: number, from: number): Promise<TrainingFailure | null> {
  const own = session;
  const places = [from, application].flatMap((each) => placesOf(each, LETTER_PARTS));
  try {
    // First what was typed a moment ago, and the language of this letter.
    await Promise.all(places.map((place) => save(own, place)));
    const { letter } = await copyLetter(application, from, headersOf(own));
    if (own.hasEnded) return null;
    for (const part of LETTER_PARTS) {
      const place = letterPlace(application, part);
      own.saves[place] = savesOf(own, place) + 1;
      receive(own, place, letter[part] ?? null);
    }
    return null;
  } catch (error) {
    if (own.hasEnded) return null;
    if (error instanceof ApiError && error.status === 409) void loadTraining(); // another tab has started it
    return failureOf(error);
  }
}

/** It was deleted, with its letter and its request for a recommendation letter. */
export function forgetApplication(application: number): void {
  const own = session;
  for (const place of placesOf(application)) {
    clearTimeout(own.timers[place]);
    own.saves[place] = savesOf(own, place) + 1;
  }
  const { [application]: _, ...letters } = own.state.letters;
  update(own, { letters });
}

/** At sign-out: what is not saved is sent once more, and nothing stays on the device. */
export function forgetTraining(): void {
  const own = session;
  own.hasEnded = true;
  for (const timer of Object.values(own.timers)) clearTimeout(timer);
  for (const part of unsavedParts(own)) if (canHelp(own, part)) void save(own, part);
  session = newSession();
  store.set(session.state);
}

let isListening = false;
function listen() {
  if (isListening) return;
  isListening = true;
  window.addEventListener('online', () => {
    for (const part of unsavedParts(session)) if (partOf(session.state, part).failure === 'generic') void save(session, part);
  });
  window.addEventListener('beforeunload', (event) => {
    if (unsavedParts(session).length) event.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
}
