/**
 * Each tab keeps its own student, and what happens when the sign-in ends while the tab is open
 * (docs/contracts.md, COMPARE-9). Everything is real except HTTP. Another tab only changes localStorage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  EXPORT, FULL_ATTEMPT, LATEST, PACKAGE_INFO, QUICK_ATTEMPT, SAVE, SUBMIT, TAB_KEY, UI, USER, authenticate, click, comparison,
  expectPath, finishFullQuiz, finishQuickQuiz, openQuiz, openResults, openSite, option, quizPageSays, reload, saved, savedResults, server,
  signOut, textOf, visit,
} from "@/test/quizResults";
import { LANGUAGES, PROGRAMS, SHOWN, exportOf, fullQuizResponse, type Language } from "@/test/comparisonFixtures";
import { accessToken, hearFromOtherTab } from "@/test/tokens";

const builders = vi.hoisted(() => ({ excel: vi.fn(async () => new Blob(["excel"])) }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const SECOND = { ...USER, id: 8, username: "second" };
const A = accessToken(USER.id);
const A_NEWER = accessToken(USER.id, 2);
const B = accessToken(SECOND.id);
const [FIRST] = SHOWN;
const OTHERS = [PROGRAMS[5], PROGRAMS[6]].map((program, index) => ({ ...program, rank: index + 1 }));
const otherResults = () => fullQuizResponse(OTHERS, 2, "other.snapshot.token");
const QUICK_SUBMIT = "/api/submit/initial";
const ACCOUNT_URLS = [QUICK_SUBMIT, SAVE, LATEST, EXPORT];
const BOTH = [QUICK_ATTEMPT, FULL_ATTEMPT];

const store = (token: string) => {
  localStorage.setItem("access_token", token);
  localStorage.setItem("refresh_token", `refresh of ${token}`);
};
const forget = () => ["access_token", "refresh_token"].forEach((key) => localStorage.removeItem(key));
const signInAnswers = (token: string, user = USER) => {
  const reply = { access_token: token, refresh_token: `refresh of ${token}`, token_type: "bearer", user };
  server.replies["/api/auth/login"] = reply;
  server.replies["/api/auth/me"] = user;
};
/** The server refuses requests without one of these tokens, except the quick quiz, which also works signed out. */
const accept = (...tokens: string[]) => {
  for (const url of [SAVE, LATEST, EXPORT]) {
    server.failures[url] = ({ headers }) =>
      tokens.some((token) => headers.get("Authorization") === `Bearer ${token}`) ? undefined : { status: 401, detail: "Synthetic server text" };
  }
};
const headersOf = (url: string, method?: string) => server.requests(url, method).map(({ headers }) => headers.get("Authorization") ?? null);
const siteCopy = async () => (await import("@/i18n")).getCopy();
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const inTab = () => sessionStorage.getItem(TAB_KEY);
const { ui, panel, openCompare, pageHeading } = comparison();

let downloads: string[];
beforeEach(() => {
  downloads = [];
  server.replies[EXPORT] = exportOf("xlsx");
  URL.createObjectURL = vi.fn(() => "blob:synthetic");
  URL.revokeObjectURL = vi.fn();
  const follow = HTMLAnchorElement.prototype.click;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) downloads.push(this.download);
    else follow.call(this);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

describe("two students in two tabs", () => {
  it("saves, downloads and deletes as the student of this tab after someone else signed in elsewhere", async () => {
    store(A);
    accept(A, B);
    const copy = await openQuiz();
    store(B);
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    await quizPageSays(ui.quizSaved);
    await waitFor(() => expect(server.account).not.toBeNull());
    await openCompare();
    click(ui.excel);
    await waitFor(() => expect(downloads).toHaveLength(1));
    click(ui.delete);
    await waitFor(() => expect(server.account).toBeNull());

    expect(saved()).toEqual(BOTH);
    expect(headersOf(QUICK_SUBMIT)).toEqual([`Bearer ${A}`]);
    expect(headersOf(SAVE)).toEqual([`Bearer ${A}`, `Bearer ${A}`]);
    expect(headersOf(LATEST, "PUT")).toEqual([`Bearer ${A}`]);
    expect(headersOf(LATEST, "DELETE")).toEqual([`Bearer ${A}`]);
    expect(headersOf(EXPORT)).toEqual([`Bearer ${A}`]);
    expect(localStorage.getItem("access_token")).toBe(B); // the other tab is not disturbed
  });

  it("reads the account page as the student of this tab", async () => {
    store(A);
    await openSite("/");
    store(B);
    server.fetched = [];
    server.fetchedAs = [];
    await visit("/account");
    await waitFor(() => expect(server.requests("/api/quiz/attempts")).not.toEqual([]));
    await waitFor(() => expect(server.fetched).toEqual(expect.arrayContaining([PACKAGE_INFO, "/api/user/invoices"])));
    for (const url of ["/api/quiz/attempts", "/api/quiz/results"]) expect(new Set(headersOf(url))).toEqual(new Set([`Bearer ${A}`]));
    expect(new Set(server.fetchedAs)).toEqual(new Set([`Bearer ${A}`]));
  });

  it("saves nothing for either student after this one signed out and someone else signed in in another tab", async () => {
    store(A);
    accept(A, B);
    const copy = await openQuiz();
    await settle();
    server.sent = []; // this student's own requests until now
    forget();
    hearFromOtherTab(null);
    store(B);
    hearFromOtherTab(B);
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    await quizPageSays(ui.quizSignedOut);
    for (const url of ACCOUNT_URLS) expect(headersOf(url).filter(Boolean)).toEqual([]);
    expect(saved()).toEqual([]);
    expect(server.account).toBeNull();
    await openCompare();
    await waitFor(() => expect(textOf(panel())).toContain(ui.inThisTab));
  });

  it("goes on with a newer sign-in of the same student from another tab", async () => {
    store(A);
    accept(A_NEWER); // the older one has expired
    const copy = await openQuiz();
    store(A_NEWER);
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    await quizPageSays(ui.quizSaved);
    expect(saved()).toEqual(BOTH);
    await waitFor(() => expect(server.account).not.toBeNull());
  });

  it("stays signed out in a tab that was opened signed out, until the student signs in there", async () => {
    accept(A, B);
    const copy = await openQuiz();
    store(B);
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    await quizPageSays(ui.quizSignedOut);
    for (const url of ACCOUNT_URLS) expect(headersOf(url).filter(Boolean)).toEqual([]);
    expect(saved()).toEqual([]);

    signInAnswers(A);
    fireEvent.click(within(document.querySelector<HTMLElement>(".quiz-container")!).getByRole("link", { name: ui.signIn }));
    await expectPath("/login");
    await authenticate(await siteCopy(), "login");
    await quizPageSays(ui.quizSaved);
    expect(saved()).toEqual(BOTH);
    expect(headersOf(SAVE).filter(Boolean)).toEqual([`Bearer ${A}`, `Bearer ${A}`]);
    await waitFor(() => expect(headersOf(LATEST, "PUT").filter(Boolean)).toEqual([`Bearer ${A}`]));
  });

  it("offers no package to claim in a tab that was opened signed out", async () => {
    const copy = await openSite("/");
    store(B);
    await visit("/packages");
    await screen.findByRole("heading", { name: copy.packagesPage.allPackages });
    await settle();
    expect(server.fetchedAs.filter(Boolean)).toEqual([]);
    expect(screen.queryAllByRole("button", { name: new RegExp(copy.packages.claim.upgrade) })).toEqual([]);
  });

  it("signing out leaves someone else's sign-in in another tab", async () => {
    store(A);
    await openSite("/");
    store(B);
    act(() => signOut());
    expect(localStorage.getItem("access_token")).toBe(B);
    expect(localStorage.getItem("refresh_token")).toBe(`refresh of ${B}`);
    const copy = await siteCopy();
    expect(screen.getByRole("link", { name: copy.nav.logIn })).toBeInTheDocument();
  });

  it("belongs to the other student after a reload, who does not get the results", async () => {
    store(A);
    accept(B); // A's sign-in has expired, so nothing was saved
    await openResults();
    await settle();
    store(B);
    signInAnswers(B, SECOND);
    await reload("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(server.accepted.filter(({ method, url }) => url === LATEST && method === "put")).toEqual([]);
    expect(inTab()).toBeNull();
  });
});

/** The full quiz again, with other answers and other programs. */
async function anotherFullQuiz(language: Language) {
  const copy = await siteCopy();
  server.replies[SUBMIT] = otherResults();
  click(UI[language].edit);
  await screen.findByText("Synthetic full?");
  fireEvent.click(option("SECOND"));
  click(copy.quiz.submit);
  await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
  await settle();
}

describe.each(LANGUAGES)("when the sign-in ends while the tab is open, in %s", (language) => {
  const words = UI[language];
  const page = comparison(language);
  const says = (text: string) => waitFor(() => expect(textOf(page.panel())).toContain(text));
  /** Results on /compare. The server no longer accepts the student's token, as after 30 minutes. */
  const open = async () => {
    store(A);
    accept(A_NEWER);
    signInAnswers(A_NEWER);
    server.replies["/api/auth/me"] = USER;
    await openResults(language);
    await waitFor(() => expect(server.requests(LATEST, "PUT")).toHaveLength(1));
    await settle();
  };
  const alertLink = async () => {
    const alert = await within(page.panel()).findByRole("alert");
    expect(textOf(alert)).toContain(words.deleteAfterSignIn);
    expect(alert).not.toHaveTextContent(words.deleteFailed);
    expect(alert).not.toHaveTextContent("Synthetic server text");
    const link = within(alert).getByRole("link", { name: words.signIn });
    expect(link).toHaveAttribute("href", "/login");
    expect(link.getAttribute("target") ?? "_self").toBe("_self");
    return link;
  };

  it("still says where the results are, also after another full quiz", async () => {
    await open();
    page.add(FIRST);
    await anotherFullQuiz(language);
    await page.openCompare();
    await says(words.inThisTab);
    expect(textOf(page.panel())).not.toContain(words.notSaved);
  });

  it.each([
    { when: "saving was refused", lastSaved: false },
    { when: "they were saved before", lastSaved: true },
  ])("keeps the results that could not be deleted, and deletes them for good after signing in ($when)", async ({ lastSaved }) => {
    await open();
    if (lastSaved) {
      server.account = null;
      accept(A);
      await reload("/compare", language);
      await waitFor(() => expect(server.account).not.toBeNull());
      await waitFor(() => page.slotButton(0, words.addProgram));
      accept(A_NEWER);
    } else {
      server.account = savedResults(otherResults()); // from an earlier quiz
      page.add(FIRST);
      await page.openCompare();
    }
    const before = server.requests(LATEST, "DELETE").length;
    click(words.delete);
    const link = await alertLink();
    expect(server.requests(LATEST, "DELETE")).toHaveLength(before + 1);
    expect(page.panel()).not.toHaveTextContent(words.takeQuiz);
    if (!lastSaved) page.expectSelected(FIRST);
    expect(inTab()).not.toBeNull();
    expect(server.account).not.toBeNull();

    fireEvent.click(link);
    await expectPath("/login");
    await authenticate(await siteCopy(), "login");
    await expectPath("/compare");
    await waitFor(() => expect(page.pageHeading()).toHaveFocus());
    await waitFor(() => page.slotButton(1, words.addProgram));
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(server.account?.comparison.programs).toEqual(SHOWN));
    await settle();

    click(words.delete);
    await waitFor(() => expect(page.panel()).toHaveTextContent(words.takeQuiz));
    expect(server.account).toBeNull();
    expect(inTab()).toBeNull();
    await reload("/compare", language);
    await waitFor(() => expect(page.panel()).toHaveTextContent(words.takeQuiz));
  });

  it.each(["was refused", "was removed in another tab"])("keeps saying that saved results are saved after the sign-in %s", async (how) => {
    store(A);
    accept(A);
    await openResults(language);
    await waitFor(() => expect(server.account).not.toBeNull());
    await settle();
    if (how === "was refused") accept(A_NEWER);
    else {
      forget();
      hearFromOtherTab(null);
    }
    const isSaved = () => {
      expect(textOf(page.panel())).toContain(words.savedOn.split("{date}")[0]);
      expect(textOf(page.panel())).not.toContain(words.inThisTab);
      expect(textOf(page.panel())).not.toContain(words.notSaved);
    };
    await page.openCompare();
    isSaved();
    click(words.delete);
    await alertLink();
    isSaved();
  });

  it("\"Start over\" empties the quiz, and the results wait on the comparison page with the same message", async () => {
    await open();
    server.account = savedResults(otherResults());
    click(words.reset);
    await screen.findByText("Synthetic quick?");
    expect(option()).not.toHaveClass("selected");
    await settle();
    await visit("/compare");
    await waitFor(() => page.slotButton(0, words.addProgram));
    await alertLink();
    expect(inTab()).not.toBeNull();
    expect(screen.queryByRole("link", { name: words.backToResults })).not.toBeInTheDocument();
  });

  it("another failure keeps the message to try again, without a link", async () => {
    store(A);
    await openResults(language);
    await waitFor(() => expect(server.account).not.toBeNull());
    server.failures[`DELETE ${LATEST}`] = { status: 500 };
    await page.openCompare();
    click(words.delete);
    const alert = await within(page.panel()).findByRole("alert");
    expect(alert).toHaveTextContent(words.deleteFailed);
    expect(within(alert).queryByRole("link")).not.toBeInTheDocument();
    expect(textOf(alert)).not.toContain(words.deleteAfterSignIn);
  });

  it("says the same when the sign-in was removed in another tab", async () => {
    store(A);
    accept(A);
    const copy = await openQuiz(language);
    await finishQuickQuiz(copy);
    await quizPageSays(words.quizSaved);
    forget();
    await finishFullQuiz(copy);
    await quizPageSays(words.quizSignedOut);
    await page.openCompare();
    await says(words.inThisTab);
    click(words.delete);
    await alertLink();
    expect(page.panel()).not.toHaveTextContent(words.takeQuiz);
    expect(inTab()).not.toBeNull();
    expect(saved()).toEqual([QUICK_ATTEMPT]);
  });
});
describe("signing in again after the sign-in ended", () => {
  /** Two full quizzes that the server refused. */
  async function openUnsaved() {
    store(A);
    accept(A_NEWER, B);
    await openResults();
    await settle();
    await anotherFullQuiz("en");
    await openCompare();
    click(ui.delete);
    return within(await within(panel()).findByRole("alert")).getByRole("link", { name: ui.signIn });
  }

  it("saves the latest results and every quiz for the same student", async () => {
    signInAnswers(A_NEWER);
    fireEvent.click(await openUnsaved());
    await expectPath("/login");
    await authenticate(await siteCopy(), "login");
    await expectPath("/compare");
    await waitFor(() => expect(server.account?.comparison.programs).toEqual(OTHERS));
    expect(saved().map(({ quiz_type }) => quiz_type)).toEqual(["initial", "extended", "extended"]);
  });

  it("gives nothing to another student", async () => {
    const link = await openUnsaved();
    signInAnswers(B, SECOND);
    fireEvent.click(link);
    await expectPath("/login");
    await authenticate(await siteCopy(), "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(server.accepted.filter(({ method, url }) => url === SAVE || (url === LATEST && method === "put"))).toEqual([]);
    expect(inTab()).toBeNull();
    expect(pageHeading()).toBeInTheDocument();
  });

  it("does not give a later full quiz to another student after a reload either", async () => {
    await openUnsaved();
    store(B);
    signInAnswers(B, SECOND);
    await reload("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(server.accepted.filter(({ method, url }) => url === LATEST && method === "put")).toEqual([]);
    expect(inTab()).toBeNull();
    expect(screen.queryByRole("button", { name: ui.addProgram })).not.toBeInTheDocument();
  });
});
