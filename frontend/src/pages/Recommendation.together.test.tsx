/**
 * The request for a recommendation letter beside the motivation letter of the same application: they share a store, and neither may touch the other
 * (docs/decisions/0034-recommendation-letter.md, "API" and "The page"). Everything is real except HTTP and the clock. All texts are invented.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { HOME_ZONE, account, clock, resetClock, type Application } from "@/test/applications";
import { LETTERS, LETTER_TEXT, SECTIONS, chooseLetter, goTo as goToLetterStep, letterApi, letterPuts, openLetter, press, savedLetter, savedPartOf, typeText } from "@/test/letters";
import { server, visit } from "@/test/quizResults";
import {
  EMPTY, RECOMMENDATIONS, REQUEST_TEXT, addTarget, chooseRequest, chooseWay, clipboard, expectStep, factField, goTo, messageField, openRequest, requestApi, requestPuts, savedOf,
  savedRequest, teacherField, typeInto, wayButton,
} from "@/test/recommendations";
import { CV_TEXT, answering, button, cvAccount, everything, findAlert, lockedBox, page, seconds, signedIn } from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const LETTER = "Synthetic opening of the letter", MESSAGE = "Synthetic message to the teacher";
let target: Application;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  target = addTarget("Synthetic robotics", "Example Academy");
});
afterEach(() => {
  resetClock();
  Reflect.deleteProperty(navigator, "clipboard");
});
const settled = () => seconds(2.1);
const text = REQUEST_TEXT.en;
const packageEnds = () => Object.assign(cvAccount, { failure: { status: 403 }, canEdit: false });

it("keeps the unsaved message when the motivation letter is deleted, and saves it afterwards", async () => {
  savedLetter(target, "opening", { text: LETTER });
  savedRequest(target, "teacher", { name: "Prof. Synthetic" });
  const { [`PUT ${requestApi(target, "request")}`]: usual } = server.failures;
  server.failures[`PUT ${requestApi(target, "request")}`] = { status: 500 };
  await openRequest(target, "request");
  typeInto(messageField(), MESSAGE);
  await settled();
  await findAlert(CV_TEXT.en.failed);
  await visit(LETTERS);
  await chooseLetter(target);
  await goToLetterStep("preview");
  await answering("yes", () => fireEvent.click(button(LETTER_TEXT.en.delete)));
  await waitFor(() => expect(account.letters[target.id]).toBeUndefined());
  expect(savedOf(target, "teacher")?.name).toBe("Prof. Synthetic");
  server.failures[`PUT ${requestApi(target, "request")}`] = usual;
  await seconds(35);
  await waitFor(() => expect(savedOf(target, "request")?.text).toBe(MESSAGE));
  expect(SECTIONS.flatMap((each) => letterPuts(target, each)), "the deleted letter is not written again").toEqual([]);
  await visit(RECOMMENDATIONS);
  await chooseRequest(target);
  await goTo("request");
  expect(messageField()).toHaveValue(MESSAGE);
});

it("keeps the motivation letter, with its two versions, when the request is deleted", async () => {
  savedLetter(target, "opening", { text: LETTER });
  savedRequest(target, "request", { text: MESSAGE });
  await openLetter(target, "opening");
  savedLetter(target, "opening", { text: "Written on another device" });
  typeText("Mine, not saved yet");
  await settled();
  await findAlert(CV_TEXT.en.conflict);
  await visit(RECOMMENDATIONS);
  await chooseRequest(target);
  await goTo("preview");
  await answering("yes", () => fireEvent.click(button(text.delete)));
  await waitFor(() => expect(account.recommendations[target.id]).toBeUndefined());
  expect(server.requests(letterApi(target), "DELETE")).toEqual([]);
  await findAlert(CV_TEXT.en.conflict);
  await press(CV_TEXT.en.keepMine);
  await waitFor(() => expect(savedPartOf(target, "opening")?.text).toBe("Mine, not saved yet"));
});

it("does not open the motivation letter for writing when the package ended with an unsaved message", async () => {
  savedLetter(target, "opening", { text: LETTER });
  await openRequest(target, "request");
  packageEnds();
  typeInto(messageField(), MESSAGE);
  await settled();
  await findAlert(CV_TEXT.en.ended);
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect(messageField(), "the text stays to be copied").toHaveValue(MESSAGE);
  await visit(LETTERS);
  await waitFor(() => expect(lockedBox("en")).toBeTruthy());
  await chooseLetter(target);
  expect(page().queryAllByRole("textbox")).toEqual([]);
});

it("saves what was typed a moment before the way is changed, and what is changed twice in a row", async () => {
  await openRequest(target, "facts");
  typeInto(factField("work"), "Synthetic radio");
  await chooseWay("draft");
  expectStep("teacher");
  expect(document.activeElement).toBe(wayButton("draft"));
  await chooseWay("teacher");
  await settled();
  await waitFor(() => expect(savedOf(target, "facts")).toEqual({ ...EMPTY.facts, work: "Synthetic radio" }));
  expect(requestPuts(target, "teacher").at(-1)?.content.way ?? "teacher").toBe("teacher");
  expect(wayButton("teacher")).toBeChecked();
});

it("keeps what the teacher has seen out of everything that is made for others", async () => {
  const secret = "Only for me: saw me solder";
  const copied = clipboard(async () => undefined);
  savedRequest(target, "facts", { ...EMPTY.facts, work: "Synthetic radio", name: "Ana Synthetic" });
  savedRequest(target, "draft", { knows: "Synthetic years", name: "Ana Synthetic" });
  await openRequest(target, "teacher");
  typeInto(teacherField("name"), "Prof. Synthetic");
  typeInto(teacherField("know"), secret);
  await goTo("request");
  await press(text.ready);
  await goTo("preview");
  expect(everything()).not.toContain(secret);
  await press(text.copyMessage);
  await chooseWay("draft");
  expect(everything()).not.toContain(secret);
  await press(text.copyDraft);
  expect(copied).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(copied.mock.calls)).not.toContain(secret);
  const others = server.sent.filter(({ url }) => !url.endsWith("/teacher"));
  expect(JSON.stringify(others)).not.toContain(secret);
});
