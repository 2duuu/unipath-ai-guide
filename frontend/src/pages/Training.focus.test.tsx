/** Someone who uses only the keyboard goes on at a heading: of the page they opened, or after a button that went away. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { HOME_ZONE, clock, links, resetClock } from "@/test/applications";
import { expectPath, openSite, server, visit } from "@/test/quizResults";
import {
  CARDS, CV, CV_TEXT, TRAINING, alerts, button, cvAccount, field, findAlert, flush, goTo, heading, main, openCards, openCv, queryButton, savedPart,
  seconds, signedIn, titled, type,
} from "@/test/training";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(resetClock);

it("moves the focus to the heading when the CV is opened from its card, and on the way back", async () => {
  await openCards("en");
  await waitFor(() => expect(links(CV)).toHaveLength(1));
  fireEvent.click(links(CV)[0]);
  await expectPath(CV);
  await waitFor(() => expect(heading(1, "CV")[0]).toHaveFocus());
  fireEvent.click(links(CARDS)[0]);
  await expectPath(CARDS);
  await waitFor(() => expect(heading(1)[0]).toHaveFocus());
});

describe.each([["the CV", CV], ["the cards", CARDS]])("after a button that goes away, on the page of %s", (_, path) => {
  const text = CV_TEXT.en;

  /** Presses it as with the keyboard, which leaves the focus on it. */
  function press(name: string) {
    button(name).focus();
    fireEvent.click(button(name));
  }
  async function expectAtHeading(gone: string) {
    await waitFor(() => expect(queryButton(gone)).toBeNull());
    await flush();
    const focused = document.activeElement!;
    expect(focused.tagName, "what has the focus").toMatch(/^H[1-6]$/);
    expect(main()).toContainElement(focused as HTMLElement);
  }
  async function writeInEducation() {
    await openCv();
    await goTo("education");
    type("education", "title", "Mine");
  }

  it.each(["keepMine", "useOther"] as const)("the choice between two versions: %s", async (choice) => {
    await writeInEducation();
    savedPart("education", titled("education", "Theirs"));
    await seconds(2.1);
    await findAlert(text.conflict);
    await visit(path);
    await findAlert(text.conflict);
    press(text[choice]);
    await expectAtHeading(text[choice]);
  });

  it("\"Try again\" after a save that failed", async () => {
    await writeInEducation();
    cvAccount.failure = { status: 500 };
    await seconds(2.1);
    await findAlert(text.failed);
    if (path !== CV) {
      // The page sends the text again when it opens, so the server fails until then.
      await visit(path);
      await findAlert(text.failed);
      await flush();
    }
    cvAccount.failure = null;
    press(text.tryAgain);
    await expectAtHeading(text.tryAgain);
  });

  it("\"Try again\" after loading failed", async () => {
    server.failures[`GET ${TRAINING}`] = { status: 500 };
    await openSite(path);
    await waitFor(() => expect(alerts()).not.toBe(""));
    delete server.failures[`GET ${TRAINING}`];
    press(text.tryAgain);
    await expectAtHeading(text.tryAgain);
  });
});

it("leaves the focus in a field where the student went on typing after \"Try again\"", async () => {
  await openCv();
  await goTo("education");
  type("education", "title", "Mine");
  cvAccount.failure = { status: 500 };
  await seconds(2.1);
  await findAlert(CV_TEXT.en.failed);
  cvAccount.failure = null;
  button(CV_TEXT.en.tryAgain).focus();
  fireEvent.click(button(CV_TEXT.en.tryAgain));
  field("education", "title").focus();
  await waitFor(() => expect(queryButton(CV_TEXT.en.tryAgain)).toBeNull());
  expect(field("education", "title")).toHaveFocus();
});
