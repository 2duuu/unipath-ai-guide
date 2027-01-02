/**
 * Who can use the page "Cost calculator", its list of estimates and deleting them (docs/decisions/0036-cost-calculator.md, "Page", and 0040-two-packages.md).
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { hold, links, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { accessToken } from "@/test/tokens";
import { authenticate, expectPath, server, signOut, textOf, visit } from "@/test/quizResults";
import { alerts, answering, everything, main, page, seconds } from "@/test/training";
import {
  CALCULATOR, COSTS, COST_TEXT, ESTIMATES, PERIODS_EXAMPLE, RATES, atLeast, content, costAccount, emptyCosts, expectTotals, findTitle, fromRecords, listed, money, openCalculator,
  openFromList, openNew, openSaved, paid, press, saved, scholarship, signedIn, startClock, testName, totalRegion, type, withCosts, TEST_DATA,
} from "@/test/costs";

beforeEach(startClock);
afterEach(resetClock);

const PRIVATE = "Private synthetic program";
const queryPress = (name: string) => [...page().queryAllByRole("button", { name }), ...page().queryAllByRole("link", { name })];
const fields = () => main().querySelectorAll("input, select, textarea");
const lock = () => main().querySelectorAll("svg.lucide-lock");

describe.each(LANGUAGES)("the page in %s", (language: Language) => {
  const text = COST_TEXT[language];

  it("says what it is for to a signed-out student, who comes back after signing in", async () => {
    const copy = await openCalculator(language);
    expect(links("/packages")).toEqual([]);
    expect([fields().length, queryPress(text.new).length]).toEqual([0, 0]);
    expect([...server.requests(COSTS), ...server.requests(RATES)]).toEqual([]);
    emptyCosts();
    fireEvent.click(page().getByRole("link", { name: text.signIn }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath(CALCULATOR);
    await findTitle(language);
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
  });

  it("is open for a student without a package", async () => {
    signedIn("free");
    await openCalculator(language);
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
    expect(textOf(main())).toContain(say(text.savedOf, { used: 0, limit: 3 }));
    expect([lock().length, links("/packages").length]).toEqual([0, 0]);
    expect(textOf(main())).not.toContain(text.payForOne);
  });

  it("lists each estimate with its name and its monthly total", async () => {
    signedIn();
    costAccount.testData = TEST_DATA;
    saved(withCosts({ rent: paid("month", 300) }, { program: "Robotics", university: "Synthetic University" }));
    saved(content({ program: "Only a program" }));
    saved(content({ university: "Only a university" }));
    saved(fromRecords("test-1"));
    saved();
    await openCalculator(language);
    const expected = [
      ["Robotics, Synthetic University", atLeast(language, 300)], ["Only a program", text.none], ["Only a university", text.none],
      [testName(language, 1), money(language, 742)], [say(text.numbered, { n: 5 }), text.none],
    ];
    await waitFor(() => expect(listed()).toHaveLength(5));
    listed().forEach(({ link, text: entry }, index) => {
      expect(textOf(link)).toContain(expected[index][0]);
      expect(entry).toContain(expected[index][1]);
    });
    expect(fields()).toHaveLength(0);
  });

  it("shows each monthly total after the scholarship", async () => {
    signedIn();
    saved({ ...PERIODS_EXAMPLE, program: "Robotics", scholarship: scholarship(300, "semester") }); // 60 of 700
    await openCalculator(language);
    await waitFor(() => expect(listed()).toHaveLength(1));
    expect(listed()[0].text).toContain(text.month);
    expect(listed()[0].text).toContain(money(language, 640));
  });

  it("shows each monthly total in the currency of its estimate", async () => {
    signedIn();
    const rent = { rent: paid("month", 300) };
    saved(withCosts(rent, { program: "In euros" }));
    saved(withCosts(rent, { program: "In lei", currency: "RON" }));
    saved(withCosts(rent, { program: "In kronor", currency: "SEK" }));
    await openCalculator(language);
    await waitFor(() => expect(listed().map(({ text: entry }) => entry)).toEqual([
      expect.stringContaining(atLeast(language, 300)), expect.stringContaining(atLeast(language, 1500, "RON")), expect.stringContaining(atLeast(language, 3000, "SEK")),
    ]));
  });

  it.each([["free", 3], ["application_prep", 10]] as const)("starts as many estimates as %s has room for and says why", async (tier, limit) => {
    const why = tier === "free" ? say(text.freeLimit, { free: 3, n: 10 }) : say(text.limit, { n: limit });
    const other = tier === "free" ? say(text.limit, { n: limit }) : say(text.freeLimit, { free: 3, n: 10 });
    signedIn(tier);
    for (let count = 1; count < limit; count++) saved();
    await openNew(language);
    await visit(CALCULATOR);
    await waitFor(() => expect(textOf(main())).toContain(why));
    expect(textOf(main())).not.toContain(other);
    expect(links("/packages")).toHaveLength(1);
    // Nothing can be paid yet, so this is only text, and has no price.
    expect(textOf(main()).split(text.payForOne)).toHaveLength(tier === "free" ? 2 : 1);
    expect(queryPress(text.payForOne)).toEqual([]);
    expect(links("/packages").filter((link) => textOf(link).includes(text.payForOne))).toEqual([]);
    expect(textOf(main())).toContain(say(text.savedOf, { used: limit, limit }));
    expect(listed()).toHaveLength(limit);
    expect(queryPress(text.new)).toEqual([]);
    expect(costAccount.estimates).toHaveLength(limit);
    // Room again after one is gone.
    await openFromList(say(text.numbered, { n: 1 }));
    await answering("yes", () => fireEvent.click(page().getByRole("button", { name: text.deleteOne })));
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
    expect(textOf(main())).toContain(say(text.savedOf, { used: limit - 1, limit }));
    for (const gone of [why, text.payForOne]) expect(textOf(main())).not.toContain(gone);
  });

  it("says the same to a free student when another tab took the last place", async () => {
    signedIn("free");
    saved();
    saved();
    await openCalculator(language);
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
    saved();
    await press(text.new);
    await waitFor(() => expect(textOf(main())).toContain(say(text.freeLimit, { free: 3, n: 10 })));
    expect(textOf(main()), "there is no package").not.toContain(say(text.limit, { n: 3 }));
    expect(costAccount.estimates).toHaveLength(3);
  });

  it("says it once, and no longer after an estimate is deleted, when another tab took the last place", async () => {
    signedIn("free");
    saved();
    saved();
    await openCalculator(language);
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
    saved();
    await press(text.new);
    const why = say(text.freeLimit, { free: 3, n: 10 });
    await waitFor(() => expect(listed()).toHaveLength(3));
    expect.soft(textOf(main()).split(why).length - 1, "times").toBe(1);
    await openFromList(say(text.numbered, { n: 1 }));
    await answering("yes", () => fireEvent.click(page().getByRole("button", { name: text.deleteOne })));
    await waitFor(() => expect(queryPress(text.new)).toHaveLength(1));
    expect(textOf(main()), "there is room again").not.toContain(why);
  });

  it("deletes one estimate after a question", async () => {
    signedIn();
    const kept = saved(content({ program: "Kept" }));
    const { id } = await openSaved(content({ program: PRIVATE }), language);
    const button = () => page().getByRole("button", { name: text.deleteOne });
    expect(await answering("no", () => fireEvent.click(button()))).not.toBe("");
    expect(costAccount.estimates).toHaveLength(2);
    expect(await answering("yes", () => fireEvent.click(button()))).not.toBe("");
    await waitFor(() => expect(textOf(main())).toContain(text.deleted));
    expect(server.requests(`${ESTIMATES}/${id}`, "DELETE")).toHaveLength(1);
    expect(costAccount.estimates).toEqual([kept]);
    expect(listed().map(({ link }) => textOf(link))).toEqual([expect.stringContaining("Kept")]);
    await seconds(35);
    expect(costAccount.estimates, "nothing saves it again").toEqual([kept]);
  });

  it("deletes all estimates after a question", async () => {
    signedIn();
    saved(content({ program: PRIVATE }));
    saved();
    await openCalculator(language);
    const button = await waitFor(() => page().getByRole("button", { name: text.deleteAll }));
    expect(await answering("no", () => fireEvent.click(button))).not.toBe("");
    expect(listed()).toHaveLength(2);
    expect(await answering("yes", () => fireEvent.click(page().getByRole("button", { name: text.deleteAll })))).not.toBe("");
    await waitFor(() => expect(listed()).toEqual([]));
    expect(costAccount.estimates).toEqual([]);
    expect(everything()).not.toContain(PRIVATE);
  });
});

describe("the limit of the package", () => {
  const { new: start, limit, savedOf, freeLimit, payForOne } = COST_TEXT.en;
  const words = (text: string) => text.split(/\{\w+\}/).at(-1)!; // what follows the numbers

  it("does not exist in the highest package", async () => {
    signedIn("guided_support");
    for (let count = 0; count < 20; count++) saved();
    await openNew();
    await visit(CALCULATOR);
    await waitFor(() => expect(listed()).toHaveLength(21));
    expect(queryPress(start)).toHaveLength(1);
    for (const text of [limit, savedOf]) expect(textOf(main())).not.toContain(words(text));
    for (const text of [freeLimit.split("{")[0], payForOne]) expect(textOf(main())).not.toContain(text);
  });

  it("closes no estimate from a higher package", async () => {
    signedIn("free");
    for (let n = 1; n <= 5; n++) saved(content({ program: `Program ${n}` }));
    await openCalculator();
    await waitFor(() => expect(listed()).toHaveLength(5));
    expect(textOf(main())).toContain(say(freeLimit, { free: 3, n: 10 }));
    expect(queryPress(start)).toEqual([]);
    await openFromList("Program 5");
    type(COST_TEXT.en.program, "Changed");
    await seconds(2.5);
    await waitFor(() => expect(costAccount.estimates[4].content.program).toBe("Changed"));
  });
});

describe("the page", () => {
  it("keeps the open estimate only in the router state, and Back returns to the list", async () => {
    signedIn();
    const { id } = await openSaved(content({ program: PRIVATE }));
    expect(JSON.stringify(window.history.state)).toContain(`"estimate":${id}`);
    expect(window.location.href).not.toMatch(/\d{2}$|\?|#/);
    await visit(-1);
    await waitFor(() => expect(listed()).toHaveLength(1));
  });

  it("says that it is loading, and that it failed with a way to try again", async () => {
    signedIn();
    server.failures[`GET ${COSTS}`] = { status: 500 };
    const copy = await openCalculator();
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    expect(queryPress(COST_TEXT.en.new)).toEqual([]);
    delete server.failures[`GET ${COSTS}`];
    const release = hold(`GET ${COSTS}`);
    await press(copy.common.tryAgain);
    expect(textOf(main())).not.toContain(COST_TEXT.en.payForOne);
    await release();
    await waitFor(() => expect(queryPress(COST_TEXT.en.new)).toHaveLength(1));
    expect(alerts()).toBe("");
  });

  it("forgets everything at sign-out, also what arrives after it", async () => {
    signedIn();
    await openSaved(content({ program: PRIVATE }));
    type(COST_TEXT.en.university, "Private synthetic university");
    const release = hold(`PUT ${ESTIMATES}/${costAccount.estimates[0].id}`);
    await seconds(2.5);
    act(() => signOut());
    await waitFor(() => expect(page().getByRole("link", { name: COST_TEXT.en.signIn })).toBeInTheDocument());
    expect(everything()).not.toMatch(/Private synthetic/);
    // Another student signs in without a reload.
    emptyCosts();
    saved(content({ program: "Program of another" }));
    server.replies["/api/auth/login"] = {
      access_token: accessToken(8), refresh_token: "another-refresh", token_type: "bearer", user: { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false },
    };
    fireEvent.click(page().getByRole("link", { name: COST_TEXT.en.signIn }));
    await expectPath("/login");
    fireEvent.change(document.getElementById("username")!, { target: { value: "another" } });
    fireEvent.change(document.getElementById("password")!, { target: { value: "synthetic-pass-1" } });
    fireEvent.click(document.querySelector("form button[type=submit]")!);
    await expectPath(CALCULATOR);
    await release();
    await waitFor(() => expect(listed()).toHaveLength(1));
    await seconds(35);
    expect(textOf(listed()[0].link)).toContain("Program of another");
    expect(everything()).not.toMatch(/Private synthetic/);
    expect(costAccount.estimates).toHaveLength(1);
  });
});
