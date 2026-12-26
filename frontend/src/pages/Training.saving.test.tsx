/**
 * How the CV saves itself, and what happens when it cannot (docs/decisions/0028-cv-and-letter-training.md, "Saving").
 * Everything is real except HTTP and the clock. Signing out: Training.signOut.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, hold, links, pageText, resetClock } from "@/test/applications";
import { authenticate, expectPath, server, stored, visit, visited } from "@/test/quizResults";
import {
  CARDS, CV, CV_API, CV_TEXT, TRAINING, alerts, allPuts, button, cvAccount, everything, expectWritten, field, findAlert, findSteps, flush, goTo,
  openCv, puts, queryButton, saveState, savedPart, savedTitles, seconds, signedIn, titled, type, typed,
} from "@/test/training";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(resetClock);

const text = CV_TEXT.en;
const MINE = "Synthetic school", THEIRS = "Another synthetic school";
const write = (title = MINE) => type("education", "title", title);
const saves = (...titles: string[]) => waitFor(() => expect(savedTitles("education")).toEqual(titles));
const sent = () => puts("education").map(({ data }) => JSON.parse(data));
/** Another tab or device saves the section. */
const changeElsewhere = (title = THEIRS) => savedPart("education", titled("education", title));
async function openEducation() {
  await openCv();
  await goTo("education");
}
/** Whether the browser would ask before closing or reloading the tab. */
function asksBeforeClosing() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
const comeBack = () => act(async () => {
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
});

describe.each(LANGUAGES)("saving in %s", (language) => {
  const own = CV_TEXT[language];

  it("happens by itself within 2 seconds, and is said beside the heading", async () => {
    await openCv(language);
    await goTo("education", language);
    expect(saveState(language)).toBe("");
    const release = hold(`PUT ${CV_API}/education`);
    type("education", "title", MINE, language);
    await seconds(2.1);
    expect(sent()).toEqual([{ content: titled("education", MINE), revision: null }]);
    expect(saveState(language)).toBe(own.saving);
    await release();
    await waitFor(() => expect(saveState(language)).toBe(own.savedNow));
    const { revision } = cvAccount.cv.education!;
    type("education", "title", THEIRS, language);
    await seconds(2.1);
    expect(sent()[1]).toEqual({ content: titled("education", THEIRS), revision });
    expect(alerts()).toBe("");
  });

  it("says when it fails, keeps the text and succeeds with the button", async () => {
    await openCv(language);
    await goTo("education", language);
    cvAccount.failure = { status: 500 };
    type("education", "title", MINE, language);
    await seconds(2.1);
    await findAlert(own.failed);
    expect(alerts()).not.toContain("Synthetic detail");
    expect(saveState(language)).not.toBe(own.savedNow);
    expect(field("education", "title", language)).toHaveValue(MINE);
    cvAccount.failure = null;
    fireEvent.click(button(own.tryAgain));
    await flush();
    await saves(MINE);
    await waitFor(() => expect(alerts()).toBe(""));
    expect(saveState(language)).toBe(own.savedNow);
  });

  it.each([[401, "expired"], [403, "ended"]] as const)("says why after an answer %i, and keeps the text", async (status, name) => {
    await openCv(language);
    await goTo("education", language);
    cvAccount.failure = { status };
    type("education", "title", MINE, language);
    await seconds(2.1);
    await findAlert(own[name]);
    expect(links("/login").length > 0).toBe(status === 401);
    expect(everything()).toContain(MINE);
  });

  it("asks which version to keep after another tab changed the part", async () => {
    await openCv(language);
    await goTo("education", language);
    changeElsewhere();
    type("education", "title", MINE, language);
    await seconds(2.1);
    await findAlert(own.conflict);
    await waitFor(() => expect(pageText()).toContain(own.other));
    expect(pageText()).toContain(THEIRS);
    expect(button(own.keepMine)).toBeEnabled();
    expect(button(own.useOther)).toBeEnabled();
    expect(field("education", "title", language)).toHaveValue(MINE);
  });
});

describe("saving", () => {
  it("happens at once on a change of step or page, and going there and back loses nothing", async () => {
    await openEducation();
    write();
    fireEvent.click(button(text.next));
    await flush();
    expect(savedTitles("education")).toEqual([MINE]);
    await goTo("education");
    write(THEIRS);
    fireEvent.click(links(CARDS)[0]);
    await flush();
    expect(savedTitles("education")).toEqual([THEIRS]);
    await expectPath(CARDS);
    await visit(CV);
    await goTo("education");
    expect(typed("education").title).toBe(THEIRS);
  });

  it("always ends with the newest text, also when it was typed while a save was on its way", async () => {
    await openEducation();
    const release = hold(`PUT ${CV_API}/education`);
    write("First");
    await seconds(2.1);
    expect(sent()).toHaveLength(1);
    write("Second");
    await seconds(2.1);
    write(MINE);
    await release();
    await seconds(4);
    await saves(MINE);
    expect(field("education", "title")).toHaveValue(MINE);
    expect(alerts(), "its own save is no other version").toBe("");
    expect(saveState()).toBe(text.savedNow);
  });

  it("succeeds with the same text after an answer got lost", async () => {
    await openEducation();
    cvAccount.failure = {};
    write();
    await seconds(2.1);
    await findAlert(text.failed);
    changeElsewhere(MINE); // it had arrived
    cvAccount.failure = null;
    await seconds(30);
    await waitFor(() => expect(alerts()).toBe(""));
    write(THEIRS);
    await seconds(2.1);
    await saves(THEIRS);
    expect(alerts()).toBe("");
  });

  it("is tried again at least every 30 seconds and when the connection is back, with the newest text", async () => {
    await openEducation();
    cvAccount.failure = {};
    write("First");
    await seconds(2.1);
    await findAlert(text.failed);
    for (let times = 0; times < 3; times++) {
      const before = sent().length;
      await seconds(30.5);
      expect(sent().length).toBeGreaterThan(before);
    }
    write(MINE);
    cvAccount.failure = null;
    act(() => void window.dispatchEvent(new Event("online")));
    await flush();
    expect(savedTitles("education")).toEqual([MINE]);
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it("keeps a text that is not saved on other pages of the site, where it is tried again too", async () => {
    await openEducation();
    cvAccount.failure = { status: 500 };
    write();
    await seconds(2.1);
    await visit("/contact");
    await seconds(5);
    await visit(CV);
    await goTo("education");
    expect(field("education", "title")).toHaveValue(MINE);
    await findAlert(text.failed);
    await visit("/contact");
    cvAccount.failure = null;
    await seconds(31);
    await saves(MINE);
  });

  it("makes the browser ask before closing only while something is not saved", async () => {
    await openEducation();
    expect(asksBeforeClosing()).toBe(false);
    write();
    expect(asksBeforeClosing()).toBe(true);
    await seconds(2.1);
    await saves(MINE);
    await flush();
    expect(asksBeforeClosing()).toBe(false);
    cvAccount.failure = { status: 500 };
    write(THEIRS);
    await seconds(2.1);
    await visit("/contact");
    expect(asksBeforeClosing()).toBe(true);
  });

  it("goes on after the same student has signed in again", async () => {
    const copy = await openCv();
    await goTo("education");
    cvAccount.failure = { status: 401 };
    write();
    await seconds(2.1);
    await findAlert(text.expired);
    fireEvent.click(links("/login")[0]);
    await expectPath("/login");
    cvAccount.failure = null;
    await authenticate(copy, "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit(CV);
    await goTo("education");
    expect(field("education", "title")).toHaveValue(MINE);
    await seconds(31);
    await saves(MINE);
    expect(puts("education").at(-1)!.headers.Authorization).toBe("Bearer new-token");
    expect(alerts()).toBe("");
  });

  it("is not tried again by itself after the package has ended", async () => {
    await openEducation();
    Object.assign(cvAccount, { failure: { status: 403 }, canEdit: false });
    write();
    await seconds(2.1);
    await findAlert(text.ended);
    const before = sent().length;
    await seconds(120);
    act(() => void window.dispatchEvent(new Event("online")));
    await flush();
    expect(sent()).toHaveLength(before);
    expect(everything()).toContain(MINE);
  });

  it("puts nothing that was typed into addresses, the history, storage, the title or the console", async () => {
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    await openEducation();
    cvAccount.failure = { status: 500 };
    write();
    await seconds(2.1);
    await findAlert(text.failed);
    cvAccount.failure = null;
    fireEvent.click(links(CARDS)[0]);
    await saves(MINE);
    const outside = [...stored, ...visited, ...server.sent.map(({ url }) => url), ...server.fetched, document.title, ...logged.flatMap(({ mock }) => mock.calls.flat().map(String))];
    expect(outside.filter((each) => each!.includes(MINE))).toEqual([]);
  });
});

describe("a part that was changed elsewhere", () => {
  async function conflict() {
    await openEducation();
    changeElsewhere();
    write();
    await seconds(2.1);
    await findAlert(text.conflict);
    await waitFor(() => expect(pageText()).toContain(THEIRS));
  }

  it("is neither saved nor lost before the choice, while typing and other parts go on", async () => {
    await conflict();
    write(`${MINE} 2`);
    await seconds(40);
    expect(savedTitles("education")).toEqual([THEIRS]);
    await goTo("skills");
    type("skills", "name", "Soldering");
    await seconds(2.1);
    await waitFor(() => expect(savedTitles("skills")).toEqual(["Soldering"]));
    await visit("/contact");
    await visit(CV);
    await goTo("education");
    await findAlert(text.conflict);
    expect(field("education", "title")).toHaveValue(`${MINE} 2`);
    expect(savedTitles("education")).toEqual([THEIRS]);
    fireEvent.click(button(text.keepMine));
    await seconds(2.1);
    await saves(`${MINE} 2`);
    await waitFor(() => expect(alerts()).toBe(""));
    expect(pageText()).not.toContain(THEIRS);
  });

  it("is taken over with the other version, and the next save follows it", async () => {
    await conflict();
    fireEvent.click(button(text.useOther));
    await waitFor(() => expect(field("education", "title")).toHaveValue(THEIRS));
    expect(alerts()).toBe("");
    expect(everything()).not.toContain(MINE);
    await seconds(3);
    expect(savedTitles("education")).toEqual([THEIRS]);
    write(MINE);
    await seconds(2.1);
    await saves(MINE);
    expect(alerts()).toBe("");
  });

  it.each(["keepMine", "useOther"] as const)("can be empty, because the CV was deleted: %s", async (choice) => {
    changeElsewhere();
    await openEducation();
    cvAccount.cv = {};
    write();
    await seconds(2.1);
    await findAlert(text.conflict);
    await waitFor(() => expect(pageText()).toContain(text.otherEmpty));
    fireEvent.click(button(text[choice]));
    await seconds(2.1);
    if (choice === "keepMine") await saves(MINE);
    else {
      expect(field("education", "title")).toHaveValue("");
      expect(savedTitles("education")).toBeUndefined();
    }
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it("asks again when it changes once more before the choice", async () => {
    await conflict();
    changeElsewhere("A third school");
    fireEvent.click(button(text.keepMine));
    await seconds(2.1);
    await waitFor(() => expect(pageText()).toContain("A third school"));
    expect(alerts()).toContain(text.conflict);
    expect(savedTitles("education")).toEqual(["A third school"]);
    expect(field("education", "title")).toHaveValue(MINE);
  });

  it("is shown when the tab is visible again, except where text is not saved", async () => {
    savedPart("education", titled("education", "Old school"));
    savedPart("skills", titled("skills", "Soldering"));
    await openEducation();
    changeElsewhere();
    savedPart("skills", titled("skills", "Painting"));
    const before = server.requests(TRAINING, "GET").length;
    await comeBack();
    await waitFor(() => expect(field("education", "title")).toHaveValue(THEIRS));
    expect(server.requests(TRAINING, "GET").length).toBeGreaterThan(before);

    cvAccount.failure = { status: 500 };
    write(MINE);
    await seconds(2.1);
    await findAlert(text.failed);
    savedPart("projects", titled("projects", "Robot"));
    await comeBack();
    await waitFor(() => expectWritten("en", "education", "projects", "skills"));
    expect(field("education", "title")).toHaveValue(MINE);
    await goTo("skills");
    expect(field("skills", "name")).toHaveValue("Painting");
    expect(allPuts().filter(({ url }) => !url!.endsWith("/education"))).toEqual([]);
  });

  it("is a conflict too when a failed save goes through later", async () => {
    await openEducation();
    cvAccount.failure = {};
    write();
    await seconds(2.1);
    await findAlert(text.failed);
    changeElsewhere();
    await comeBack();
    cvAccount.failure = null;
    await seconds(31);
    await findAlert(text.conflict);
    expect(savedTitles("education")).toEqual([THEIRS]);
    expect(queryButton(text.keepMine)).not.toBeNull();
  });
});

it("finds the saved text after a reload", async () => {
  await openEducation();
  write();
  await seconds(2.1);
  await saves(MINE);
  cleanup();
  await openCv();
  await findSteps();
  await goTo("education");
  expect(field("education", "title")).toHaveValue(MINE);
  expect(saveState()).toBe("");
});
