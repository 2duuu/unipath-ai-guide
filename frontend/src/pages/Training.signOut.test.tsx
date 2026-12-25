/**
 * What the training sends and forgets at sign-out (docs/decisions/0028-cv-and-letter-training.md, "Saving" and "Privacy").
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HOME_ZONE, clock, hold, links, resetClock } from "@/test/applications";
import { authenticate, expectPath, openSite, server, visit, type Copy } from "@/test/quizResults";
import { accessToken } from "@/test/tokens";
import {
  CV, CV_API, CV_TEXT, TRAINING, answering, cvAccount, emptyCv, everything, expectWritten, findAlert, findSteps, goTo, holdFailure, openCv, puts, querySteps, savedPart,
  savedTitles, seconds, signedIn, titled, type,
} from "@/test/training";

const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
const MINE = "Private synthetic school", THEIRS = "School of another";
const { askSignOut, conflict, failed } = CV_TEXT.en;
let copy: Copy;

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(resetClock);

async function writeCv() {
  copy = await openCv();
  await goTo("education");
  type("education", "title", MINE);
}
/** Goes to the account page and presses "Log out" there. Returns the question that the site asked, if any. */
async function pressLogOut(answer: "yes" | "no" = "yes") {
  await visit("/account");
  const logOut = await screen.findByRole("button", { name: copy.account.logOut });
  return answering(answer, () => fireEvent.click(logOut));
}
const expectSignedOut = () => waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
/** Another student signs in through the page, without a reload, and opens the CV. */
async function signInAsOther() {
  emptyCv();
  savedPart("skills", titled("skills", THEIRS));
  server.replies["/api/auth/login"] = { access_token: accessToken(OTHER.id), refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
  await visit("/login");
  await authenticate(copy, "login");
  await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
  await visit(CV);
  await findSteps();
}
/** The other student sees only their own CV, and nothing of the first one ever reaches their account. */
async function expectForgotten() {
  expect(everything()).not.toContain(MINE);
  expectWritten("en", "skills");
  await goTo("education");
  await seconds(35);
  expect(everything()).not.toContain(MINE);
  expect(savedTitles("education")).toBeUndefined();
  expect(savedTitles("skills")).toEqual([THEIRS]);
}

describe("signing out", () => {
  it("asks nothing when everything is saved, and forgets it", async () => {
    await writeCv();
    await seconds(2.1);
    await waitFor(() => expect(savedTitles("education")).toEqual([MINE]));
    expect(await pressLogOut()).toBe("");
    await expectSignedOut();
    expect(everything()).not.toContain(MINE);
    await signInAsOther();
    await expectForgotten();
  });

  it("sends a text once more that could not be saved, after a question", async () => {
    await writeCv();
    cvAccount.failure = { status: 500 };
    await seconds(2.1);
    await findAlert(failed);
    expect(await pressLogOut("no")).toContain(askSignOut);
    expect(localStorage.getItem("access_token")).not.toBeNull();
    await visit(CV);
    await goTo("education");
    expect(everything()).toContain(MINE);

    const before = puts("education").length;
    expect(await pressLogOut("yes")).toContain(askSignOut);
    await waitFor(() => expect(puts("education").length).toBeGreaterThan(before));
    expect(puts("education").at(-1)!.headers.Authorization).toBe(`Bearer ${accessToken(7)}`);
    await expectSignedOut();
    const last = puts("education").length;
    await seconds(65);
    expect(puts("education"), "nothing is sent for someone who has left").toHaveLength(last);
    await signInAsOther();
    await expectForgotten();
  });

  it("asks while two versions wait for a choice", async () => {
    copy = await openCv();
    await goTo("education");
    savedPart("education", titled("education", THEIRS));
    type("education", "title", MINE);
    await seconds(2.1);
    await findAlert(conflict);
    expect(await pressLogOut("no")).toContain(askSignOut);
    expect(await pressLogOut("yes")).toContain(askSignOut);
    await expectSignedOut();
    expect(savedTitles("education"), "the other version stays").toEqual([THEIRS]);
    await signInAsOther();
    await expectForgotten();
  });

  it.each(["is saved", "fails"])("ignores the answer to a save that %s after it", async (outcome) => {
    await writeCv();
    const url = `PUT ${CV_API}/education`;
    let release = hold(url);
    if (outcome === "fails") {
      // A held answer waits only if the request succeeds, so a failure waits here.
      let fail = () => {};
      server.failures[url] = { status: 500 };
      server.replies[url] = new Promise<void>((resolve) => { fail = resolve; });
      release = async () => fail();
    }
    await seconds(2.1);
    expect(puts("education")).toHaveLength(1);
    await pressLogOut();
    await expectSignedOut();
    await signInAsOther();
    await release();
    await expectForgotten();
  });

  it("ignores a CV that arrives after it", async () => {
    savedPart("education", titled("education", MINE));
    const release = hold(`GET ${TRAINING}`);
    copy = await openSite(CV);
    await waitFor(() => expect(server.requests(TRAINING, "GET")).not.toEqual([]));
    await pressLogOut();
    await expectSignedOut();
    await signInAsOther();
    await release();
    await expectForgotten();
  });

  it("without a question sends a text that was typed a moment before, as this student", async () => {
    await writeCv();
    expect(await pressLogOut()).toBe("");
    await expectSignedOut();
    await waitFor(() => expect(savedTitles("education")).toEqual([MINE]));
    expect(puts("education").at(-1)!.headers.Authorization).toBe(`Bearer ${accessToken(7)}`);
  });

  describe("while a save is on its way and there is newer text", () => {
    const NEWEST = "Newest synthetic school";
    const titles = () => puts("education").map(({ data }) => JSON.parse(data).content[0].title);
    async function signOutDuringSave(failure: { status?: number }) {
      await writeCv();
      const fail = holdFailure("education", failure);
      await seconds(2.1);
      expect(titles()).toEqual([MINE]);
      type("education", "title", NEWEST);
      expect(await pressLogOut()).toBe("");
      await expectSignedOut();
      return fail;
    }

    it.each([[500], [undefined]])("sends the newest text once more, as this student, when the save fails with %s", async (status) => {
      const fail = await signOutDuringSave({ status });
      await signInAsOther();
      await fail();
      await seconds(65);
      expect(titles()).toEqual([MINE, NEWEST]);
      for (const { headers } of puts("education")) expect(headers.Authorization).toBe(`Bearer ${accessToken(7)}`);
      expect(everything()).not.toContain(MINE);
      expect(everything()).not.toContain(NEWEST);
    });

    it("sends it only once when that fails too", async () => {
      const fail = await signOutDuringSave({ status: 500 });
      cvAccount.failure = { status: 500 };
      await fail();
      await seconds(65);
      expect(titles()).toEqual([MINE, NEWEST]);
    });

    it("does not overwrite another version", async () => {
      const fail = await signOutDuringSave({ status: 409 });
      savedPart("education", titled("education", THEIRS));
      await fail();
      await seconds(65);
      expect(savedTitles("education")).toEqual([THEIRS]);
      expect(titles().length, "saves").toBeLessThanOrEqual(2);
    });
  });
});

it("forgets the text when another student signs in after the sign-in has expired", async () => {
  await writeCv();
  cvAccount.failure = { status: 401 };
  await seconds(2.1);
  await findAlert(CV_TEXT.en.expired);
  fireEvent.click(links("/login")[0]);
  await expectPath("/login");
  await signInAsOther();
  expect(querySteps()).not.toBeNull();
  await expectForgotten();
});
