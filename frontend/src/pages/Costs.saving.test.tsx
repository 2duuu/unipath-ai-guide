/**
 * How an estimate saves itself, and what happens when it cannot (docs/decisions/0036-cost-calculator.md, "Saving").
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { hold, links, resetClock } from "@/test/applications";
import { server, textOf, visit } from "@/test/quizResults";
import { alerts, everything, flush, main, page, seconds } from "@/test/training";
import {
  CALCULATOR, COST_TEXT, ESTIMATES, asksBeforeClosing, atLeast, changeElsewhere, content, costAccount, field, openFromList, openSaved, paid, press, savedContent, scholarship, signedIn, startClock,
  type, withCosts,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const MINE = "My synthetic program", THEIRS = "Program of another tab", BEFORE = "Earlier program";
const own = COST_TEXT.en;
const write = (program = MINE) => type(own.program, program);
const puts = () => server.requests(`${ESTIMATES}/${costAccount.estimates[0].id}`, "PUT").map(({ data }) => JSON.parse(data));
const open = () => openSaved(content({ program: BEFORE }));
const saves = (program: string) => waitFor(() => expect(savedContent().program).toBe(program));
const says = (text: string) => waitFor(() => expect(textOf(main())).toContain(text));

it.each(LANGUAGES)("an estimate saves by itself within 2 seconds and says so, in %s", async (language) => {
  const text = COST_TEXT[language];
  const { id } = await openSaved(content({ program: BEFORE }), language);
  const { revision } = costAccount.estimates[0];
  expect(textOf(main())).not.toContain(text.saved);
  const release = hold(`PUT ${ESTIMATES}/${id}`);
  type(text.program, MINE);
  await says(text.saving);
  await seconds(2.1);
  expect(puts()).toEqual([{ content: content({ program: MINE }), revision }]);
  await release();
  await says(text.saved);
  expect(textOf(main())).not.toContain(text.saving);
  type(text.program, THEIRS);
  await seconds(2.1);
  await saves(THEIRS);
  expect(alerts()).toBe("");
});

describe("saving", () => {
  it("happens at once when the student leaves the estimate", async () => {
    await open();
    write();
    await visit("/contact");
    await flush();
    expect(savedContent().program).toBe(MINE);
    await visit(CALCULATOR);
    await openFromList(MINE);
    expect(field(own.program)).toHaveValue(MINE);
  });

  it("ends with the newest text when more is typed during a save", async () => {
    const { id } = await open();
    const release = hold(`PUT ${ESTIMATES}/${id}`);
    write("First");
    await seconds(2.1);
    write(MINE);
    await release();
    await seconds(4);
    await saves(MINE);
    expect(field(own.program)).toHaveValue(MINE);
    expect(alerts(), "its own save is no other version").toBe("");
  });

  it.each([["an error of the server", { status: 500 }], ["no connection", {}]])("keeps the text after %s, and succeeds with the button", async (_, failure) => {
    await open();
    costAccount.failure = failure;
    write();
    await seconds(2.1);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    expect(textOf(main())).not.toContain(own.saved);
    expect(field(own.program)).toHaveValue(MINE);
    costAccount.failure = null;
    await press(own.tryAgain);
    await saves(MINE);
    await waitFor(() => expect(alerts()).toBe(""));
    await says(own.saved);
  });

  it("is tried again at least every 30 seconds, also on another page of the site", async () => {
    await open();
    costAccount.failure = { status: 500 };
    write();
    await seconds(2.1);
    const before = puts().length;
    await seconds(30.5);
    expect(puts().length).toBeGreaterThan(before);
    await visit("/contact");
    costAccount.failure = null;
    await seconds(31);
    await saves(MINE);
  });

  it("makes the browser ask before closing only while something is not saved", async () => {
    await open();
    expect(asksBeforeClosing()).toBe(false);
    write();
    expect(asksBeforeClosing()).toBe(true);
    await seconds(2.5);
    await saves(MINE);
    expect(asksBeforeClosing()).toBe(false);
  });

  it("says why it is not possible after the sign-in, the package or the estimate is gone, and keeps the text", async () => {
    const said: string[] = [];
    for (const status of [401, 403, 404, 500]) {
      costAccount.estimates = [];
      costAccount.failure = null;
      cleanup();
      await open();
      costAccount.failure = { status };
      write();
      await seconds(2.1);
      await waitFor(() => expect(alerts()).not.toBe(""));
      said.push(alerts());
      expect(everything(), String(status)).toContain(MINE);
      expect(links("/login").length > 0, "a link to sign in").toBe(status === 401);
    }
    expect(new Set(said).size, "a sentence for each").toBe(4);
  });
});

describe("a change in another tab", () => {
  const OTHER_VERSION = withCosts({ rent: paid("month", 300) }, { program: THEIRS, study_months: 9, scholarship: scholarship(50) });

  async function conflict() {
    const { id } = await open();
    changeElsewhere(id, OTHER_VERSION);
    write();
    await seconds(2.5);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts(), "its month after the scholarship").toContain(atLeast("en", 250));
    expect(savedContent().program, "nothing is overwritten").toBe(THEIRS);
    expect(field(own.program)).toHaveValue(MINE);
  }

  it("can be replaced with the version here", async () => {
    await conflict();
    await press(own.keepMine);
    await seconds(2.5);
    await saves(MINE);
    expect(field(own.program)).toHaveValue(MINE);
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it("can be used instead", async () => {
    await conflict();
    await press(own.useOther);
    await waitFor(() => expect(field(own.program)).toHaveValue(THEIRS));
    expect(field(own.studyMonths).value).toBe("9");
    await seconds(2.5);
    expect(savedContent()).toEqual(OTHER_VERSION);
    expect(everything()).not.toContain(MINE);
    expect(alerts()).toBe("");
    type(own.program, "Newer");
    await seconds(2.5);
    await saves("Newer");
  });

  it("waits for the choice", async () => {
    await conflict();
    const sent = puts().length;
    await seconds(65);
    expect(puts()).toHaveLength(sent);
    fireEvent.click(page().getByRole("button", { name: own.keepMine }));
    await seconds(2.5);
    await saves(MINE);
  });
});
