/**
 * Deleting the CV while something is not saved yet (docs/decisions/0028-cv-and-letter-training.md, "Preview and PDF", "Saving" and "Privacy").
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { HOME_ZONE, clock, hold, links, resetClock } from "@/test/applications";
import { openSite, server, textOf, visit, type Copy } from "@/test/quizResults";
import { accessToken } from "@/test/tokens";
import {
  CARDS, CV, CV_API, CV_TEXT, alerts, answering, button, cvAccount, everything, field, findAlert, flush, goTo, holdFailure, main, openCv, page, puts,
  queryButton,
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

/** The next deletion fails, but only when the returned function is called. The ones after it go as usual. */
function holdFailedDeletion(failure: { status?: number }) {
  const usual = server.replies[DELETION];
  let fail = () => {};
  server.failures[DELETION] = failure;
  server.replies[DELETION] = new Promise<void>((resolve) => { fail = resolve; });
  return async () => {
    await act(async () => fail());
    await flush();
    delete server.failures[DELETION];
    server.replies[DELETION] = usual;
  };
}
/** Confirms the deletion of a saved CV in the preview, and waits until it is on its way. */
async function startDeletion() {
  await confirmDeletion();
  await waitFor(() => expect(deletions()).toHaveLength(1));
}
async function openSavedCv() {
  savedPart("education", titled("education", OLD));
  const copy = await openCv();
  await goTo("preview");
  return copy;
}

describe("a deletion that fails", () => {
  const reports = (message: string) => page().queryAllByRole("alert").filter((alert) => textOf(alert).includes(message));
  const messageOf = (copy: Copy, status?: number) => copy.applications.failures[status === 401 ? "signIn" : "generic"];

  describe.each([[500], [undefined], [401]])("with %s", (status) => {
    it.each([
      ["another step", () => goTo("skills")],
      ["the page with the cards", () => visit(CARDS)],
      ["the preview, after leaving it and coming back", async () => {
        await goTo("skills");
        await goTo("preview");
      }],
    ])("is reported on %s", async (_, go) => {
      const copy = await openSavedCv();
      const fail = holdFailedDeletion({ status });
      await startDeletion();
      await go();
      expect(alerts()).toBe("");
      await fail();
      await waitFor(() => expect(reports(messageOf(copy, status)), "alerts about it").toHaveLength(1));
      expect(links("/login").filter((link) => main().contains(link)), "links to sign in").toHaveLength(status === 401 ? 1 : 0);
      expect(savedTitles("education")).toEqual([OLD]);
    });
  });

  it("stays reported from step to step, until a new deletion starts", async () => {
    const copy = await openSavedCv();
    const fail = holdFailedDeletion({ status: 500 });
    await startDeletion();
    await goTo("skills");
    await fail();
    await waitFor(() => expect(reports(messageOf(copy))).toHaveLength(1));
    await goTo("education");
    expect(reports(messageOf(copy))).toHaveLength(1);
    await goTo("preview");
    expect(reports(messageOf(copy))).toHaveLength(1);

    const answer = hold(DELETION);
    await confirmDeletion();
    await waitFor(() => expect(deletions()).toHaveLength(2));
    expect(alerts(), "during the new deletion").toBe("");
    await answer();
    await waitFor(() => expect(page().getByText(text.deleted)).toBeInTheDocument());
    await goTo("skills");
    expect(alerts(), "after it").toBe("");
    expect(cvAccount.cv).toEqual({});
  });
});

describe("the button to delete, during a deletion", () => {
  /** It is there for a screen reader too, but asks and sends nothing. */
  async function expectLocked() {
    expect(button(text.delete)).toHaveAttribute("aria-disabled", "true");
    expect(button(text.delete), "can have the focus").not.toBeDisabled();
    expect(await answering("yes", () => fireEvent.click(button(text.delete))), "the question").toBe("");
    expect(deletions()).toHaveLength(1);
  }

  it.each([
    ["at once", async () => {}],
    ["after another step", async () => {
      await goTo("skills");
      type("skills", "name", NEW);
      await goTo("preview");
    }],
    ["after another page", async () => {
      await visit(CARDS);
      await visit(CV);
      await goTo("preview");
    }],
  ])("cannot be used again: %s", async (_, leaveAndReturn) => {
    await openSavedCv();
    const answer = hold(DELETION);
    await startDeletion();
    await leaveAndReturn();
    await expectLocked();
    await answer();
    await seconds(5);
    expect(deletions()).toHaveLength(1);
  });

  it("cannot be used again without the package either", async () => {
    cvAccount.canEdit = false;
    savedPart("education", titled("education", OLD));
    await openSite(CV);
    await screen.findByRole("button", { name: text.delete });
    const answer = hold(DELETION);
    await startDeletion();
    await visit(CARDS);
    await visit(CV);
    await expectLocked();
    await answer();
    await waitFor(() => expect(queryButton(text.delete)).toBeNull());
    expect(cvAccount.cv).toEqual({});
  });

  it("works again after it has ended", async () => {
    await openSavedCv();
    const fail = holdFailedDeletion({ status: 500 });
    await startDeletion();
    await goTo("skills");
    type("skills", "name", NEW);
    await goTo("preview");
    await expectLocked();
    await fail();
    await seconds(5);
    expect(button(text.delete)).not.toHaveAttribute("aria-disabled", "true");
    await confirmDeletion();
    await waitFor(() => expect(cvAccount.cv).toEqual({}));
    expect(deletions()).toHaveLength(2);
    await waitFor(() => expect(page().getByText(text.deleted)).toBeInTheDocument());
  });
});

describe("two versions that wait for a choice, during a deletion", () => {
  const MINE = "My synthetic school";
  const choices = () => [text.keepMine, text.useOther].filter((name) => queryButton(name));
  async function openWithConflict() {
    await openEducation(MINE);
    savedPart("education", titled("education", OLD));
    await seconds(2.1);
    await findAlert(text.conflict);
    await goTo("preview");
    expect(choices()).toHaveLength(2);
  }
  async function expectNoChoice() {
    expect(choices(), "in the preview").toEqual([]);
    await goTo("education");
    expect(choices(), "on the step").toEqual([]);
    await visit(CARDS);
    expect(choices(), "with the cards").toEqual([]);
    await visit(CV);
    await goTo("education");
    expect(choices(), "after coming back").toEqual([]);
  }

  it("offer no choice, and are both gone after it", async () => {
    await openWithConflict();
    const answer = hold(DELETION);
    await startDeletion();
    await expectNoChoice();
    await answer();
    await expectGone();
    expect(field("education", "title")).toHaveValue("");
    expect(choices()).toEqual([]);
    expect(alerts()).toBe("");
  });

  it("give way to what was typed after the confirmation", async () => {
    await openWithConflict();
    const answer = hold(DELETION);
    await startDeletion();
    await expectNoChoice();
    type("education", "title", NEW);
    await answer();
    await seconds(5);
    expect(field("education", "title")).toHaveValue(NEW);
    expect(savedTitles("education")).toEqual([NEW]);
    expect(JSON.parse(puts("education").at(-1)!.data).revision).toBeNull();
    expect(choices()).toEqual([]);
    expect(alerts()).toBe("");
  });

  it.each(["keepMine", "useOther"] as const)("offer the choice again when it fails: %s", async (choice) => {
    await openWithConflict();
    const fail = holdFailedDeletion({ status: 500 });
    await startDeletion();
    await expectNoChoice();
    await fail();
    await seconds(5);
    expect(choices()).toHaveLength(2);
    expect(alerts()).toContain(text.conflict);
    expect(field("education", "title")).toHaveValue(MINE);
    expect(savedTitles("education"), "before the choice").toEqual([OLD]);
    fireEvent.click(button(text[choice]));
    await seconds(5);
    const chosen = choice === "keepMine" ? MINE : OLD;
    expect(field("education", "title")).toHaveValue(chosen);
    expect(savedTitles("education")).toEqual([chosen]);
  });
});
