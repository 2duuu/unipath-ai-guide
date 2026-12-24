/**
 * The comparison stays after the quiz: in the open tab, or in the account (docs/contracts.md,
 * "Results that stay"). Everything is real except HTTP and the file builders. A reload loads every
 * module again; only storage and the fake server stay.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  EXPORT, FRESH_SNAPSHOT, LATEST, QUICK_ATTEMPT, SAVE, SUBMIT, TAB_KEY, UI, USER, WAYS, authenticate, click, comparison, expectPath,
  finishFullQuiz, finishQuickQuiz, followHeaderLogIn, openQuiz, openResults, openSite, option, reload, saved, savedResults, server,
  signOut, statusText, stored, storedLocally, textOf, visit, visited,
} from "@/test/quizResults";
import { LANGUAGES, PROGRAMS, SHOWN, SNAPSHOT, exportOf, fullQuizResponse, type Language } from "@/test/comparisonFixtures";

const builders = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const [A, B, C, D, E] = SHOWN;
/** Results that are not those of `openResults`. */
const OTHERS = [PROGRAMS[5], PROGRAMS[6]].map((program, index) => ({ ...program, rank: index + 1 }));
const otherResults = () => fullQuizResponse(OTHERS, 2, "other.snapshot.token");
const [PUT, GET, DELETE] = ["PUT", "GET", "DELETE"].map((method) => `${method} ${LATEST}`);
const requests = (method: string) => server.requests(LATEST, method);
const signIn = () => localStorage.setItem("access_token", "new-token");
/** Of the site as it was last loaded. */
const siteCopy = async () => (await import("@/i18n")).getCopy();
const inTab = () => sessionStorage.getItem(TAB_KEY);

const { ui, add, openCompare, expectSelected, expectAdded, slotButton, choose, choices, dialog, panel, pageHeading, article } = comparison();

/** On the comparison page, once it has settled: the first picker offers exactly these programs. */
async function expectOffered(programs: typeof SHOWN) {
  await waitFor(() => slotButton(0, ui.addProgram));
  expect(panel()).not.toHaveTextContent(ui.takeQuiz);
  fireEvent.click(slotButton(0, ui.addProgram));
  await screen.findByRole("dialog");
  expect(choices(PROGRAMS).map(({ item }) => "program_id" in item && item.program_id)).toEqual(programs.map((program) => program.program_id));
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}
const expectNoResults = async () => {
  await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
  expect(screen.queryByRole("button", { name: ui.addProgram })).not.toBeInTheDocument();
};
const says = (text: string) => waitFor(() => expect(textOf(panel())).toContain(text));
/** A reply that waits until it is let go. */
function delay(key: string) {
  const answer = server.replies[key] as () => unknown;
  let release!: () => void;
  server.replies[key] = new Promise((resolve) => (release = () => resolve(answer())));
  return () => act(async () => release());
}
/** The date in the text about results saved in the account. */
function savedDate(language: Language) {
  const [before, after] = UI[language].savedOn.split("{date}");
  const shown = textOf(comparison(language).panel());
  const start = shown.indexOf(before);
  expect(start, `"${before}" in "${shown}"`).toBeGreaterThanOrEqual(0);
  return shown.slice(start + before.length, shown.indexOf(after, start));
}

let downloads: string[];
beforeEach(() => {
  downloads = [];
  server.replies[EXPORT] = exportOf("xlsx");
  builders.pdf.mockReset().mockImplementation(async () => new Blob(["pdf"]));
  builders.excel.mockReset().mockImplementation(async () => new Blob(["excel"]));
  URL.createObjectURL = vi.fn(() => "blob:synthetic");
  URL.revokeObjectURL = vi.fn();
  const follow = HTMLAnchorElement.prototype.click;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) downloads.push(this.download);
    else follow.call(this);
  });
});
afterEach(() => {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

describe("signed out", () => {
  it("compares again after a reload, from sessionStorage, which holds only the comparison", async () => {
    await openResults();
    add(A, B);
    await reload("/compare");
    await expectOffered(SHOWN);
    expectSelected(); // the selection is in memory only
    expect(screen.queryByRole("link", { name: ui.backToResults })).not.toBeInTheDocument();
    fireEvent.click(slotButton(0, ui.addProgram));
    await screen.findByRole("dialog");
    choose(D);
    await waitFor(() => expectSelected(D));
    expect(textOf(article(D))).toContain(`${D.rank} ${ui.of} 21`);

    expect(Object.keys(sessionStorage)).toEqual([TAB_KEY]);
    expect(inTab()).toContain(SNAPSHOT);
    expect(inTab()).not.toMatch(/first_option|synthetic\.profile\.token|Synthetic (reasoning|quick)/);
    expect([...storedLocally, ...visited, document.cookie].join()).not.toMatch(new RegExp(`${SNAPSHOT}|${A.program_name}`));
    expect(server.sent.filter(({ url }) => url === LATEST)).toEqual([]); // there is no account to ask
  });

  it("shows the matches of a university after a reload", async () => {
    await openResults();
    await reload("/compare?tab=universities");
    await waitFor(() => slotButton(0, ui.addUniversity));
    fireEvent.click(slotButton(0, ui.addUniversity));
    await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog()).getByText(new RegExp(A.university_name))).toBeInTheDocument());
    fireEvent.click(within(dialog()).getByText(new RegExp(A.university_name)));
    await waitFor(() => expect(within(panel()).getByRole("article")).toHaveTextContent(ui.yourMatches));
    expect(panel()).not.toHaveTextContent(ui.quizForMatches);
  });

  it.each(["not json", "null", "5", "[]", "{}", '"text"', '{"comparison":{"programs":5},"snapshot":"x"}', '{"comparison":null,"snapshot":null}'])(
    "ignores and removes unreadable content: %s", async (content) => {
      sessionStorage.setItem(TAB_KEY, content);
      await openSite("/compare");
      await expectNoResults();
      expect(inTab()).toBeNull();
    });

  it("ignores and removes content that was cut off", async () => {
    await openResults();
    const content = inTab() ?? "";
    expect(content.length).toBeGreaterThan(100);
    sessionStorage.setItem(TAB_KEY, content.slice(0, -20));
    await reload("/compare");
    await expectNoResults();
    expect(inTab()).toBeNull();
  });

  it("signs in from the downloads after a reload, and returns to the comparison without a quiz to save", async () => {
    await openResults();
    const copy = await reload("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
    click(ui.excel);
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("link", { name: ui.signIn }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/compare");
    await waitFor(() => expect(pageHeading()).toHaveFocus());
    await expectOffered(SHOWN);
    expect(requests("PUT")).toHaveLength(1);
    expect(server.requests(SAVE)).toEqual([]);
  });
});

describe("signed in", () => {
  it("saves the results of a full quiz once, and compares and downloads after a reload", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    const [request] = requests("PUT");
    expect(JSON.parse(request.data)).toEqual({ snapshot: SNAPSHOT });
    expect(request.headers.get("Authorization")).toBe("Bearer new-token");
    await visit("/");
    await visit("/quiz");
    await openCompare();
    await expectOffered(SHOWN);

    await reload("/compare");
    await expectOffered(SHOWN);
    await visit("/");
    await visit("/compare");
    await expectOffered(SHOWN);
    expect(requests("PUT")).toHaveLength(1);
    click(ui.excel);
    await waitFor(() => expect(downloads).toHaveLength(1));
  });

  it("does not save the quick quiz as a comparison", async () => {
    signIn();
    await finishQuickQuiz(await openQuiz());
    await visit("/compare");
    await expectNoResults();
    expect(requests("PUT")).toEqual([]);
    expect(inTab()).toBeNull();
  });

  it("compares on another device without the quiz, and downloads with the newly signed results", async () => {
    signIn();
    server.account = savedResults();
    await openSite("/compare");
    await expectOffered(SHOWN);
    expect(screen.queryByRole("link", { name: ui.backToResults })).not.toBeInTheDocument();
    expect(requests("GET")[0].headers.get("Authorization")).toBe("Bearer new-token");
    expect(requests("PUT")).toEqual([]);

    click(ui.excel);
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(JSON.parse(server.requests(EXPORT)[0].data)).toEqual({ format: "xlsx", snapshot: FRESH_SNAPSHOT });
    expect([...storedLocally, ...visited].join()).not.toContain(FRESH_SNAPSHOT);
  });

  it.each(WAYS)("saves the results in the tab to the account after %s, in place of older ones", async (way) => {
    server.account = savedResults(otherResults());
    await openResults();
    const copy = await siteCopy();
    await followHeaderLogIn(copy);
    await authenticate(copy, way);
    await expectPath("/quiz");
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(JSON.parse(requests("PUT")[0].data)).toEqual({ snapshot: SNAPSHOT });
    expect(requests("PUT")[0].headers.get("Authorization")).toBe("Bearer new-token");
    await openCompare();
    await expectOffered(SHOWN);
    expect(server.account!.comparison.programs).toEqual(SHOWN);
  });

  it("loads the account's results after login when the tab has none", async () => {
    server.account = savedResults(otherResults());
    const copy = await openSite("/login");
    await authenticate(copy, "login");
    await expectPath("/"); // as without results
    await visit("/compare");
    await expectOffered(OTHERS);
    expect(requests("PUT")).toEqual([]);
  });

  it("saves only the comparison when signing in after a reload", async () => {
    await openResults();
    const copy = await reload("/login");
    await authenticate(copy, "login");
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    await visit("/compare");
    await expectOffered(SHOWN);
    expect(server.requests(SAVE)).toEqual([]);
  });

  it("tries again after the next reload when saving failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn();
    server.failures[PUT] = { status: 500, detail: "Synthetic server text" };
    await openResults();
    add(A);
    await openCompare();
    await says(ui.notSaved);
    expectSelected(A);
    expect(document.body).not.toHaveTextContent("Synthetic server text");
    expect(requests("PUT")).toHaveLength(1);

    server.failures = {};
    await reload("/compare");
    await waitFor(() => expect(server.account).not.toBeNull());
    await expectOffered(SHOWN);
    await waitFor(() => expect(savedDate("en")).toContain("2026"));
  });

  it.each([
    { how: "in another tab", login: false },
    { how: "after the first sign-in ended", login: true },
  ])("never shows or saves the results of another account that signed in $how", async ({ login }) => {
    signIn();
    await openResults();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    // The second student has older results of their own.
    server.account = savedResults(otherResults());
    const second = { ...USER, id: 8, username: "second" };
    server.replies["/api/auth/me"] = second;
    if (login) {
      server.replies["/api/auth/login"] = { access_token: "second-token", refresh_token: "r", token_type: "bearer", user: second };
      localStorage.removeItem("access_token");
      const copy = await reload("/login");
      await authenticate(copy, "login");
      await expectPath("/");
      await visit("/compare");
    } else {
      localStorage.setItem("access_token", "second-token");
      await reload("/compare");
    }
    await expectOffered(OTHERS);
    expect(requests("PUT")).toHaveLength(1);
    expect(inTab() ?? "").not.toContain(A.program_name);
  });

  it("shows nothing of another account when the second one has no results", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    server.account = null;
    server.replies["/api/auth/me"] = { ...USER, id: 8 };
    await reload("/compare");
    await expectNoResults();
    expect(requests("PUT")).toHaveLength(1);
    expect(inTab() ?? "").not.toContain(A.program_name);
  });
});

describe("loading from the account", () => {
  it.each(LANGUAGES)("says so in %s and does not ask for the quiz meanwhile", async (language) => {
    signIn();
    server.account = savedResults();
    const release = delay(GET);
    await openSite("/compare", language);
    const page = comparison(language);
    await waitFor(() => expect(statusText()).toContain(UI[language].loadingResults));
    expect(page.panel()).not.toHaveTextContent(UI[language].takeQuiz);
    expect(within(page.panel()).queryByRole("link", { name: UI[language].goToQuiz })).not.toBeInTheDocument();
    await release();
    await waitFor(() => page.slotButton(0, UI[language].addProgram));
    expect(statusText()).not.toContain(UI[language].loadingResults);
  });

  it("does not ask for the quiz while the sign-in itself is checked", async () => {
    signIn();
    server.account = savedResults();
    let release!: () => void;
    server.replies["/api/auth/me"] = new Promise((resolve) => (release = () => resolve(USER)));
    await openSite("/compare");
    expect(panel()).not.toHaveTextContent(ui.takeQuiz);
    await act(async () => release());
    await expectOffered(SHOWN);
  });

  it.each(LANGUAGES)("reports a failure in %s and can try again", async (language) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn();
    server.account = savedResults();
    server.failures[GET] = { status: 500, detail: "Synthetic server text" };
    await openSite("/compare", language);
    const page = comparison(language);
    const alert = await within(page.panel()).findByRole("alert");
    expect(alert).toHaveTextContent(UI[language].loadFailed);
    expect(page.panel()).not.toHaveTextContent(UI[language].takeQuiz);
    expect(document.body).not.toHaveTextContent("Synthetic server text");

    server.failures = {};
    fireEvent.click(within(page.panel()).getByRole("button", { name: UI[language].tryAgain }));
    await waitFor(() => page.slotButton(0, UI[language].addProgram));
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks for the quiz when the account has nothing", async () => {
    signIn();
    await openSite("/compare");
    await expectNoResults();
    expect(requests("GET").length).toBeGreaterThan(0);
  });
});

describe("another quiz", () => {
  it("offers the kept comparison on the first question, which a quick quiz does not remove", async () => {
    await openResults();
    const copy = await reload("/quiz");
    await screen.findByText("Synthetic quick?");
    const quiz = document.querySelector<HTMLElement>(".quiz-container")!;
    expect(quiz).toHaveTextContent(ui.alreadyResults);
    expect(within(quiz).getByRole("link", { name: ui.comparePrograms })).toHaveAttribute("href", "/compare");

    await finishQuickQuiz(copy.quiz);
    await visit("/compare");
    await expectOffered(SHOWN);
    // The quick quiz's results are in memory, so there is something to go back to.
    expect(screen.getByRole("link", { name: ui.backToResults })).toBeInTheDocument();
  });

  it("says nothing on the first question without a comparison", async () => {
    await openQuiz();
    expect(document.body).not.toHaveTextContent(ui.alreadyResults);
  });

  it("offers it only on the first question", async () => {
    const [quick] = (server.replies["/api/questions/initial"] as { questions: object[] }).questions;
    await openResults();
    server.replies["/api/questions/initial"] = { questions: [quick, { ...quick, id: "second", question: "Synthetic second?" }] };
    const copy = await reload("/quiz");
    await screen.findByText("Synthetic quick?");
    expect(document.body).toHaveTextContent(ui.alreadyResults);
    fireEvent.click(option());
    click(copy.quiz.next);
    await screen.findByText("Synthetic second?");
    expect(document.body).not.toHaveTextContent(ui.alreadyResults);
  });

  it.each(["signed out", "signed in"])("replaces it with those of a new full quiz, %s", async (who) => {
    if (who === "signed in") signIn();
    await openResults();
    server.replies[SUBMIT] = otherResults();
    const copy = await reload("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    await finishFullQuiz(copy.quiz);
    await reload("/compare");
    await expectOffered(OTHERS);
    expect(requests("PUT").map(({ data }) => JSON.parse(data).snapshot))
      .toEqual(who === "signed in" ? [SNAPSHOT, "other.snapshot.token"] : []);
  });

  it.each(["signed out", "signed in"])("keeps it when feedback empties the quiz, %s", async (who) => {
    if (who === "signed in") signIn();
    server.replies["/api/feedback"] = { status: "success" };
    const copy = await openResults();
    click(copy.giveFeedback);
    click(copy.feedback.star(4));
    click(copy.feedback.yes);
    click(copy.feedback.submit);
    await screen.findByText("Synthetic quick?");
    expect(option()).not.toHaveClass("selected");
    await visit("/compare");
    await expectOffered(SHOWN);
    expect(screen.queryByRole("link", { name: ui.backToResults })).not.toBeInTheDocument();
    await reload("/compare");
    await expectOffered(SHOWN);
    expect(requests("DELETE")).toEqual([]);
  });
});

describe("removing the results", () => {
  it.each(["signed out", "signed in"])("\"Start over\" clears them everywhere, %s, but not the quiz history", async (who) => {
    if (who === "signed in") signIn();
    await openResults();
    if (who === "signed in") await waitFor(() => expect(server.account).not.toBeNull());
    click(ui.reset);
    await screen.findByText("Synthetic quick?");
    await waitFor(() => expect(inTab()).toBeNull());
    await waitFor(() => expect(server.account).toBeNull());
    expect(requests("DELETE")).toHaveLength(who === "signed in" ? 1 : 0);
    expect(document.body).not.toHaveTextContent(ui.alreadyResults);
    await visit("/compare");
    await expectNoResults();
    await reload("/compare");
    await expectNoResults();
    expect(server.sent.filter(({ url, method }) => method === "delete" && url !== LATEST)).toEqual([]);
  });

  it("\"Start over\" on the quick quiz's results clears an earlier comparison too", async () => {
    await openResults();
    const copy = await reload("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    click(ui.reset);
    await screen.findByText("Synthetic quick?");
    await reload("/compare");
    await expectNoResults();
  });

  it("keeps them when \"Start over\" cannot delete the account's copy, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    server.failures[DELETE] = { status: 500, detail: "Synthetic server text" };
    click(ui.reset);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(ui.deleteFailed));
    expect(document.body).not.toHaveTextContent("Synthetic server text");
    await visit("/compare");
    await expectOffered(SHOWN);

    server.failures = {};
    click(ui.delete);
    await expectNoResults();
    expect(server.account).toBeNull();
  });

  describe.each(LANGUAGES)("with the button in %s", (language) => {
    const words = UI[language];
    const page = comparison(language);

    it.each(["signed out", "signed in"])("asks first, then empties the page, the tab and the account, %s", async (who) => {
      if (who === "signed in") signIn();
      await openResults(language);
      page.add(A);
      await page.openCompare();
      if (who === "signed in") await waitFor(() => expect(server.account).not.toBeNull());
      vi.mocked(window.confirm).mockReturnValueOnce(false);
      click(words.delete);
      expect(window.confirm).toHaveBeenCalledWith(words.confirmDelete);
      page.expectSelected(A);
      expect(inTab()).not.toBeNull();
      expect(requests("DELETE")).toEqual([]);

      click(words.delete);
      await waitFor(() => expect(page.panel()).toHaveTextContent(words.takeQuiz));
      await waitFor(() => expect(page.pageHeading()).toHaveFocus());
      expect(inTab()).toBeNull();
      expect(requests("DELETE")).toHaveLength(who === "signed in" ? 1 : 0);
      expect(server.account).toBeNull();
      await reload("/compare", language);
      await waitFor(() => expect(page.panel()).toHaveTextContent(words.takeQuiz));
    });

    it("keeps the results when the server cannot delete them, and can try again", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      signIn();
      await openResults(language);
      page.add(A);
      await page.openCompare();
      await waitFor(() => expect(server.account).not.toBeNull());
      server.failures[DELETE] = { status: 500 };
      click(words.delete);
      await waitFor(() => expect(within(page.panel()).getByRole("alert")).toHaveTextContent(words.deleteFailed));
      page.expectSelected(A);

      server.failures = {};
      click(words.delete);
      await waitFor(() => expect(page.panel()).toHaveTextContent(words.takeQuiz));
      expect(document.body).not.toHaveTextContent(words.deleteFailed);
      expect(server.account).toBeNull();
    });
  });
});

describe("signing out", () => {
  it("clears the tab but not the account", async () => {
    signIn();
    await openResults();
    const copy = await siteCopy();
    await waitFor(() => expect(server.account).not.toBeNull());
    act(() => signOut());
    expect(inTab()).toBeNull();
    await visit("/compare");
    await expectNoResults();
    expect(requests("DELETE")).toEqual([]);

    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    await visit("/compare");
    await expectOffered(SHOWN);
    expect(requests("PUT")).toHaveLength(1);
  });

  it("ignores results that arrive afterwards", async () => {
    signIn();
    server.account = savedResults();
    const release = delay(GET);
    await openSite("/compare");
    await waitFor(() => expect(requests("GET").length).toBeGreaterThan(0));
    act(() => signOut());
    await release();
    await expectNoResults();
    expect(inTab()).toBeNull();
  });

  it("ignores the answer to saving that arrives afterwards", async () => {
    signIn();
    const release = delay(PUT);
    await openResults();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    act(() => signOut());
    await release();
    expect(inTab()).toBeNull();
    await visit("/compare");
    await expectNoResults();
  });
});

describe.each(LANGUAGES)("what the comparison page says in %s", (language) => {
  const words = UI[language];
  const page = comparison(language);
  const shows = (text: string) => waitFor(() => expect(textOf(page.panel())).toContain(text));

  it("names the day when the results are saved in the account", async () => {
    signIn();
    await openResults(language);
    await page.openCompare();
    await waitFor(() => expect(savedDate(language)).toMatch(/20.*2026/));
    expect(savedDate(language)).not.toMatch(/T10|10:00:00Z/);
    for (const other of [words.inThisTab, words.notSaved]) expect(textOf(page.panel())).not.toContain(other);
  });

  it("says that they stay in this tab when signed out", async () => {
    await openResults(language);
    await page.openCompare();
    await shows(words.inThisTab);
    expect(textOf(page.panel())).not.toContain(words.notSaved);
    await reload("/compare", language);
    await shows(words.inThisTab);
  });

  it("says when they could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signIn();
    server.failures[PUT] = { status: 500 };
    await openResults(language);
    await page.openCompare();
    await shows(words.notSaved);
    expect(textOf(page.panel())).not.toContain(words.inThisTab);
  });
});

it("logs nothing about the results, also when the server fails", async () => {
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
  signIn();
  server.failures[PUT] = server.failures[SAVE] = { status: 500 };
  await openResults();
  await openCompare();
  await waitFor(() => expect(requests("PUT")).toHaveLength(1));
  server.failures = { [GET]: { status: 500 }, [PUT]: { status: 500 } };
  await reload("/compare");
  const logged = logs.flatMap((log) => log.mock.calls.flat().map((value) => {
    try {
      return `${String(value)} ${JSON.stringify(value)}`;
    } catch {
      return String(value);
    }
  })).join("\n");
  expect(logged).not.toMatch(new RegExp(`${SNAPSHOT}|first_option|${A.program_name}|synthetic\\.profile`));
  expect(stored.join()).not.toMatch(/first_option/);
});

// The two saves do not depend on each other.
it("saves the comparison also when the quiz history cannot be saved", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn();
  server.failures[SAVE] = (config) => (JSON.parse(config.data).quiz_type === "extended" ? { status: 500 } : undefined);
  await openResults();
  await waitFor(() => expect(server.account).not.toBeNull());
  expect(saved()).toEqual([QUICK_ATTEMPT]);
  expectAdded([A, B, C, D, E]);
});
