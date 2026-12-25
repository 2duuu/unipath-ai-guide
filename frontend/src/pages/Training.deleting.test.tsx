/**
 * Deleting the CV while something is not saved yet (docs/decisions/0028-cv-and-letter-training.md, "Preview and PDF", "Saving" and "Privacy").
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HOME_ZONE, clock, hold, resetClock } from "@/test/applications";
import { server, visit } from "@/test/quizResults";
import { accessToken } from "@/test/tokens";
import {
  CV_API, CV_TEXT, alerts, answering, button, cvAccount, everything, field, findAlert, flush, goTo, holdFailure, openCv, page, puts, queryButton,
  savedPart, savedTitles, seconds, signedIn, titled, type,
} from "@/test/training";

const text = CV_TEXT.en;
const OLD = "Private synthetic school", NEW = "Synthetic skill typed later";
const EDUCATION = `PUT ${CV_API}/education`, DELETION = `DELETE ${CV_API}`;

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(() => {
  resetClock();
  vi.restoreAllMocks();
});

const deletions = () => server.requests(CV_API, "DELETE");
/** The saves that reached the server after the deletion. */
function savesAfterDeletion() {
  const all = server.sent;
  const at = all.findIndex(({ method, url }) => method?.toUpperCase() === "DELETE" && url === CV_API);
  expect(at, "the deletion was sent").toBeGreaterThan(-1);
  return all.slice(at + 1).filter(({ method, url }) => method?.toUpperCase() === "PUT" && url?.startsWith(CV_API));
}
const confirmDeletion = async () => expect(await answering("yes", () => fireEvent.click(button(text.delete)))).toContain(text.askDelete);
async function openEducation(title = OLD) {
  const copy = await openCv();
  await goTo("education");
  type("education", "title", title);
  return copy;
}
/** A text in Education that could not be saved, although the server works again now. */
async function withFailedSave() {
  const copy = await openEducation();
  cvAccount.failure = { status: 500 };
  await seconds(2.1);
  await findAlert(text.failed);
  await goTo("preview");
  await flush();
  return copy;
}
/** The account stays empty and nothing of the old text is on the page. */
async function expectGone() {
  await seconds(65);
  expect(savesAfterDeletion().map(({ data }) => data), "saves after the deletion").toEqual([]);
  expect(cvAccount.cv).toEqual({});
  expect(everything()).not.toContain(OLD);
}
async function pressLogOut(name: string) {
  await visit("/account");
  const logOut = await screen.findByRole("button", { name });
  await answering("yes", () => fireEvent.click(logOut));
  await waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
}

describe("a text from before the deletion does not come back", () => {
  it("when its save was on its way and fails", async () => {
    await openEducation();
    const fail = holdFailure("education", { status: 500 });
    await seconds(2.1);
    expect(puts("education")).toHaveLength(1);
    await goTo("preview");
    const answer = hold(DELETION);
    await confirmDeletion();
    await fail();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    await seconds(5); // longer than the page waits before it tries a save again
    expect(savesAfterDeletion().map(({ data }) => data), "saves during the deletion").toEqual([]);
    await answer();
    await waitFor(() => expect(page().getByText(text.deleted)).toBeInTheDocument());
    await expectGone();
  });

  it.each([
    ["nothing else happens", () => {}],
    ["the connection comes back", () => act(async () => void window.dispatchEvent(new Event("online")))],
    ["the tab is hidden", () => act(async () => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    })],
    ["the tab is visible again", () => act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    })],
    ["the student presses \"Try again\"", async () => {
      const again = queryButton(text.tryAgain); // it may be gone by then
      if (again) fireEvent.click(again);
    }],
    ["the student goes to another step", () => goTo("skills")],
  ])("when %s during the deletion", async (_, happens) => {
    await withFailedSave();
    const answer = hold(DELETION);
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    cvAccount.failure = null;
    await happens();
    await flush();
    await seconds(5);
    expect(savesAfterDeletion().map(({ data }) => data), "saves during the deletion").toEqual([]);
    await answer();
    await expectGone();
  });
});

describe("a text typed after the confirmation", () => {
  it("stays, and is saved as new when the deletion has succeeded", async () => {
    savedPart("education", titled("education", OLD));
    savedPart("skills", titled("skills", "Old skill"));
    await openCv();
    await goTo("preview");
    const answer = hold(DELETION);
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    await goTo("skills");
    type("skills", "name", NEW);
    await seconds(5);
    expect(savesAfterDeletion(), "saves during the deletion").toEqual([]);
    await answer();
    expect(field("skills", "name")).toHaveValue(NEW);
    await seconds(5);
    expect(savedTitles("skills")).toEqual([NEW]);
    expect(JSON.parse(puts("skills")[0].data).revision).toBeNull();
    expect(field("skills", "name")).toHaveValue(NEW);
    expect(alerts()).toBe("");
    expect(Object.keys(cvAccount.cv), "the parts in the account").toEqual(["skills"]);
    await goTo("education");
    expect(field("education", "title")).toHaveValue("");
  });

  it("stays too when it was typed while an older save was still on its way", async () => {
    await openEducation();
    const saved = hold(EDUCATION);
    await seconds(2.1);
    expect(puts("education")).toHaveLength(1);
    await goTo("preview");
    const answer = hold(DELETION);
    await confirmDeletion();
    await goTo("education");
    type("education", "title", NEW);
    await saved();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    await seconds(5);
    expect(savesAfterDeletion(), "saves during the deletion").toEqual([]);
    await answer();
    expect(field("education", "title")).toHaveValue(NEW);
    await seconds(5);
    expect(savedTitles("education")).toEqual([NEW]);
    expect(JSON.parse(puts("education").at(-1)!.data).revision).toBeNull();
    expect(alerts()).toBe("");
  });

  it("is saved, as is the text from before, when the deletion fails", async () => {
    savedPart("projects", titled("projects", "Old project"));
    await withFailedSave();
    let fail = () => {};
    server.failures[DELETION] = { status: 500 };
    server.replies[DELETION] = new Promise<void>((resolve) => { fail = resolve; });
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    cvAccount.failure = null;
    await goTo("skills");
    type("skills", "name", NEW);
    await act(async () => fail());
    await flush();
    expect(field("skills", "name")).toHaveValue(NEW);
    await seconds(35);
    expect(savedTitles("education")).toEqual([OLD]);
    expect(savedTitles("skills")).toEqual([NEW]);
    expect(savedTitles("projects")).toEqual(["Old project"]);
    await goTo("education");
    expect(field("education", "title")).toHaveValue(OLD);
  });
});

describe("signing out after the confirmation", () => {
  const expectSentAsFirst = () => {
    expect(deletions()).toHaveLength(1);
    expect(deletions()[0].headers.Authorization).toBe(`Bearer ${accessToken(7)}`);
  };

  it.each(["is saved", "fails"])("still deletes the CV when an older save on its way %s", async (outcome) => {
    savedPart("skills", titled("skills", "Old skill"));
    const copy = await openEducation();
    const release = outcome === "fails" ? holdFailure("education", { status: 500 }) : hold(EDUCATION);
    await seconds(2.1);
    expect(puts("education")).toHaveLength(1);
    await goTo("preview");
    await confirmDeletion();
    await pressLogOut(copy.account.logOut);
    await release();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    expectSentAsFirst();
    await expectGone();
  });

  it("saves what was typed after it as this student, when the deletion has finished", async () => {
    savedPart("education", titled("education", OLD));
    const copy = await openCv();
    await goTo("preview");
    const answer = hold(DELETION);
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    await goTo("skills");
    type("skills", "name", NEW);
    await pressLogOut(copy.account.logOut);
    await seconds(5);
    expect(savesAfterDeletion(), "saves during the deletion").toEqual([]);
    await answer();
    await seconds(65);
    expectSentAsFirst();
    expect(savesAfterDeletion()).toHaveLength(1);
    expect(puts("skills")[0].headers.Authorization).toBe(`Bearer ${accessToken(7)}`);
    expect(JSON.parse(puts("skills")[0].data).revision).toBeNull();
    expect(savedTitles("skills")).toEqual([NEW]);
    expect(Object.keys(cvAccount.cv), "the parts in the account").toEqual(["skills"]);
    expect(everything()).not.toContain(NEW);
  });

  it("sends no older text after a deletion that is on its way", async () => {
    const copy = await withFailedSave();
    const answer = hold(DELETION);
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(1));
    cvAccount.failure = null;
    await pressLogOut(copy.account.logOut);
    await answer();
    expectSentAsFirst();
    await expectGone();
  });
});
