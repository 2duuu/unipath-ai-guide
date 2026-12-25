/**
 * The document checklist on the page "Documents" (docs/decisions/0024-document-checklist.md). documentsText.json holds the strings that
 * the contract fixes. The markup is open in it, so everything is found by role and name. What the account holds: applications.ts.
 */
import { expect } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { openSite, textOf } from "./quizResults";
import { account, onPage, type Application, type ChecklistDocument, type Kind, type Status } from "./applications";
import texts from "./documentsText.json";

export const DOCS = texts;

/** Puts the values into a text such as "{n} of {total} ready". */
export const say = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
export const progress = (language: Language, n: number, total: number) => say(DOCS[language].progress, { n, total });
export const kindName = (language: Language, kind: Kind) => DOCS[language].kinds[kind];
/** How the page names a document. */
export const nameOf = (language: Language, document: ChecklistDocument) => document.name ?? kindName(language, document.kind!);
/** How it is named among the dates. */
export const asDate = (language: Language, name: string) => say(DOCS[language].asDate, { name });

export const heading = () => screen.getByRole("heading", { level: 1 });
export const findHeading = (language: Language) => screen.findByRole("heading", { level: 1, name: DOCS[language].title });
export async function openDocuments(language: Language) {
  const copy = await openSite("/documents", language);
  await findHeading(language);
  await act(async () => {});
  return copy;
}

// --- The cards ---

/** The button in the heading of each application, in the order of the page. */
export const cardButtons = () =>
  screen.queryAllByRole("heading", { level: 2 }).filter(onPage).flatMap((each) => {
    const button = each.querySelector<HTMLButtonElement>("button[aria-expanded]");
    return button ? [button] : [];
  });
export function cardButton(application: Application) {
  const found = cardButtons().filter((button) =>
    [application.program_name, application.university_name].every((name) => textOf(button).includes(name)));
  expect(found, `the heading of "${application.program_name}"`).toHaveLength(1);
  return found[0];
}
/** The largest element that belongs to this application alone. */
export function card(application: Application): HTMLElement {
  const button = cardButton(application);
  const others = screen.getAllByRole("heading").filter((each) =>
    each.matches("h1") || (each.matches("h2") && onPage(each) && !each.contains(button) && !each.closest("form")));
  let element: HTMLElement = button;
  while (!others.some((other) => element.parentElement!.contains(other))) element = element.parentElement!;
  return element;
}
export const isOpen = (application: Application) => cardButton(application).getAttribute("aria-expanded") === "true";
/** Waits for the cards, and opens this one if it is closed. */
export async function openCard(application: Application) {
  await waitFor(() => cardButton(application));
  if (!isOpen(application)) fireEvent.click(cardButton(application));
  await waitFor(() => expect(isOpen(application)).toBe(true));
  return card(application);
}
/** The folder in the open card. */
export function folder(application: Application) {
  const found = card(application).querySelectorAll<HTMLElement>("[data-testid=document-folder]");
  expect(found, "one folder in the open card").toHaveLength(1);
  return found[0];
}
export const folderShows = (application: Application) => [folder(application).dataset.ready, folder(application).dataset.total];

// --- The documents ---

const documentHeadings = () =>
  screen.queryAllByRole("heading", { level: 3 }).filter((each) => onPage(each) && !each.closest("form"));
/** The names of the documents that the page shows, in its order. */
export const shownNames = () => documentHeadings().map(textOf);
export const expectNames = (...names: string[]) => waitFor(() => expect(shownNames()).toEqual(names));
/** The part of the page that belongs to this document alone. */
export function item(name: string): HTMLElement {
  const found = documentHeadings().filter((each) => textOf(each) === name);
  expect(found, `the document "${name}"`).toHaveLength(1);
  const [own] = found;
  const inList = own.closest<HTMLElement>("li, [role=listitem], article");
  if (inList) return inList;
  const others = [...document.querySelectorAll("h1, h2, h3, form, [data-testid=document-folder]")].filter((each) => each !== own);
  let element: HTMLElement = own;
  while (!others.some((other) => element.parentElement!.contains(other))) element = element.parentElement!;
  return element;
}
export const statusSelect = (language: Language, name: string) =>
  screen.getByRole<HTMLSelectElement>("combobox", { name: `${DOCS[language].status}: ${name}` });
export const shownStatus = (language: Language, name: string) => textOf(statusSelect(language, name).selectedOptions[0]);
export const setStatus = (language: Language, name: string, status: Status) => pick(language, statusSelect(language, name), status);
/** Chooses a status by its text. */
export function pick(language: Language, select: HTMLSelectElement, status: Status) {
  const { value } = [...select.options].find((option) => textOf(option) === DOCS[language].statuses[status])!;
  fireEvent.change(select, { target: { value } });
}
export const itemButton = (language: Language, action: "edit" | "delete", name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name: `${DOCS[language][action]}: ${name}` });

// --- The forms ---

export const addButton = (language: Language) => screen.getByRole<HTMLButtonElement>("button", { name: DOCS[language].add });
export const queryAnother = (language: Language) => screen.queryByLabelText<HTMLInputElement>(DOCS[language].another);
export const field = (language: Language, name: "another" | "dueForAll" | "name" | "status" | "due" | "note") =>
  screen.getByLabelText<HTMLInputElement & HTMLSelectElement>(DOCS[language][name]);
export async function openAdd(language: Language, application?: Application) {
  if (application) await openCard(application);
  fireEvent.click(await waitFor(() => addButton(language)));
  await waitFor(() => expect(queryAnother(language)).not.toBeNull());
}
export async function openEdit(language: Language, name: string) {
  fireEvent.click(await waitFor(() => itemButton(language, "edit", name)));
  await waitFor(() => field(language, "name"));
}
const formOf = (language: Language) => (queryAnother(language) ?? field(language, "name")).form!;
export const openFormOf = (language: Language) => within(formOf(language));
/** The general documents that the form offers, each with whether it is ticked. */
export const offered = (language: Language) => openFormOf(language).queryAllByRole<HTMLInputElement>("checkbox")
  .map((each) => [Object.values(DOCS[language].kinds).find((name) => within(each.closest("form")!).queryByRole("checkbox", { name }) === each), isTicked(each)]);
const isTicked = (box: HTMLElement) => (box as HTMLInputElement).checked || box.getAttribute("aria-checked") === "true";
export const box = (language: Language, kind: Kind) =>
  openFormOf(language).getByRole<HTMLInputElement>("checkbox", { name: kindName(language, kind) });
export const tick = (language: Language, ...kinds: Kind[]) => kinds.forEach((kind) => fireEvent.click(box(language, kind)));
export const type = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } });
export function submit(language: Language) {
  const found = [...formOf(language).querySelectorAll("button")].filter((button) => button.type === "submit");
  expect(found, "one button that sends the form").toHaveLength(1);
  fireEvent.click(found[0]);
}
export const cancel = (language: Language) => fireEvent.click(openFormOf(language).getByRole("button", { name: DOCS[language].cancel }));
export const isFormOpen = () => [...document.querySelectorAll("form")].some(onPage);

/** The names that the account holds for an application, in its order. */
export const savedNames = (language: Language, application: Application) =>
  account.documents.filter(({ application_id }) => application_id === application.id).map((each) => nameOf(language, each));
