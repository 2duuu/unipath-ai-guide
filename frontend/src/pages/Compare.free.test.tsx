/**
 * The comparison page for a free student, with the package, and when the package changes
 * (docs/decisions/0027-free-and-full-comparison.md, "The pages"). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, SHOWN, fullQuizResponse, type Language } from "@/test/comparisonFixtures";
import {
  LISTS, PROGRAMS_V2, TEXT_V2, comparisonOf, fullResponseV2, listsOf, pointsPattern, withoutPart, type ProgramV2,
} from "@/test/comparisonV2";
import {
  EN, PACKAGE, basicComparison, buyInCheckout, freePage, goTo, heard, leaveOnAccountPage, lockName, packageLinks, serveByPackage, setPackage,
  signIn, takeQuizzes,
} from "@/test/freeComparison";
import {
  FRESH_SNAPSHOT, LATEST, SAVED_AT, TAB_KEY, UI, authenticate, expectPath, openResults, openSite, reload, server, textOf, type Copy,
} from "@/test/quizResults";
import { SUBMIT_FULL, type V2Response } from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

const [A, B, C, D, U1] = PROGRAMS_V2;
type Item = Parameters<ReturnType<typeof freePage>["named"]>[1];
const as = (item: ProgramV2) => item as unknown as Item;

beforeEach(() => serveByPackage());

const resultsShown = (page: ReturnType<typeof freePage>) => waitFor(() => expect(page.slots()).toHaveLength(3));
/** Chooses programs on the page. */
async function choose(page: ReturnType<typeof freePage>, ...programs: ProgramV2[]) {
  await resultsShown(page);
  for (const program of programs) {
    fireEvent.click(page.slotButton(page.articles().length, page.ui.addProgram));
    await screen.findByRole("dialog");
    page.choose(as(program));
    await waitFor(() => expect(page.articles().some((article) => textOf(article).includes(program.program_name))).toBe(true));
  }
}
const names = (page: ReturnType<typeof freePage>) =>
  page.articles().map((article) => PROGRAMS_V2.find(({ program_name }) => textOf(within(article).getAllByRole("heading")[0]) === program_name)?.program_name);
/** A signed-out student's results of the full quiz, opened as another address in the same tab. */
async function open(language: Language = "en", full?: V2Response) {
  if (full) serveByPackage({ full });
  await takeQuizzes("full", language);
  return reload("/compare", language);
}

/** What follows the heading of the parts, up to the next heading. */
function breakdown(copy: Copy, article: HTMLElement) {
  const headings = within(article).getAllByRole("heading");
  const at = headings.findIndex((heading) => textOf(heading) === copy.comparison.breakdown);
  expect(at).toBeGreaterThanOrEqual(0);
  const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  return within(article).getAllByRole("listitem")
    .filter((item) => follows(headings[at], item) && (!headings[at + 1] || follows(item, headings[at + 1])));
}
const partItem = (items: HTMLElement[], name: string) => {
  const found = items.filter((item) => textOf(item).startsWith(name));
  expect(found, name).toHaveLength(1);
  return found[0];
};
function expectParts(copy: Copy, language: Language, article: HTMLElement, program: ProgramV2, isFull: boolean) {
  const { parts } = v2Copy(copy);
  const items = breakdown(copy, article);
  for (const part of program.components) {
    const item = partItem(items, parts[part.id]);
    const said = heard(item);
    if (part.status === "scored" && (isFull || part.id === "field")) expect(said, part.id).toMatch(pointsPattern(part, language));
    if (part.status === "scored" && !isFull && part.id !== "field") {
      expect(said, part.id).toContain(lockName(language));
      expect(said).not.toMatch(/\d/);
      expect(item.querySelector("svg"), "a lock").not.toBeNull();
      expect(item.querySelector("[style*=width]"), "no bar").toBeNull();
    } else expect(said, part.id).not.toContain(PACKAGE);
    if (part.status === "unknown") expect(said).toContain(TEXT_V2[language].unknown);
    expect(said).not.toMatch(/null|undefined|NaN/);
  }
  return items;
}

describe.each(LANGUAGES)("a signed-out student's comparison in %s", (language) => {
  const page = freePage(language);
  const { ui } = page;

  it("shows the field's points first, then the others with a lock or as unknown", async () => {
    const copy = await open(language);
    await choose(page, B, D);
    for (const program of [B, D]) {
      const items = expectParts(copy, language, page.article(as(program)), program, false);
      expect(textOf(items[0])).toContain(v2Copy(copy).parts.field);
      expect(items.filter((item) => /\d\s*\/\s*\d/.test(textOf(item)))).toHaveLength(1);
    }
    expect(D.components.some(({ status }) => status === "unknown")).toBe(true);
    expect(page.panel()).not.toHaveTextContent(ui.pdf);
  });

  it("keeps everything else free: index, place, lists, notices and facts", async () => {
    const copy = await open(language);
    await choose(page, D, U1);
    for (const program of [D, U1]) {
      const article = page.article(as(program));
      const text = textOf(article);
      if (program.rank !== null) expect(text).toContain(`${program.rank} ${ui.of} 14`);
      expect(text).toContain(v2Copy(copy).coverage(program.coverage.known, program.coverage.answered));
      const lists = listsOf(program);
      for (const list of LISTS) {
        const heading = within(article).getByRole("heading", { name: TEXT_V2[language][list] });
        const items = within(heading.parentElement!).queryAllByRole("listitem").map(textOf);
        expect(items, list).toEqual(lists[list].map((id) => v2Copy(copy).parts[id]));
      }
      expect([...article.querySelectorAll("dl")].at(-1)!.querySelectorAll("dt")).toHaveLength(14);
    }
  });

  it("has only the box when the field was not asked", async () => {
    const full = fullResponseV2();
    const without = (entry: object) => {
      const { components, coverage, match_score } = withoutPart(entry as ProgramV2, "field");
      Object.assign(entry, { components, coverage, match_score });
    };
    [...full.matches, ...full.unranked].forEach(without);
    const copy = await open(language, full);
    await choose(page, A);
    const items = breakdown(copy, page.article(as(A)));
    expect(items.map(textOf).filter((text) => text.startsWith(v2Copy(copy).parts.field))).toEqual([]);
    expect(items.length).toBeGreaterThan(3);
    for (const item of items) expect(heard(item)).not.toMatch(/\d/);
  });

  it("has two places, and the third leads to the one box about the full comparison", async () => {
    await open(language);
    await resultsShown(page);
    page.expectLockedSlot(); // before anything is chosen
    await choose(page, A, B);
    page.expectLockedSlot();
    expect(names(page)).toEqual([A, B].map(({ program_name }) => program_name));
    expect(page.panel()).toHaveTextContent(new RegExp(`\\b2 (programs|programe)`));
    expect(page.panel()).not.toHaveTextContent(/up to 3|cel mult 3/);
    expect(page.downloads()).toEqual([]);

    const box = page.box();
    expect(box).toHaveTextContent(PACKAGE);
    expect(box).toHaveTextContent(/PDF/);
    expect(box).toHaveTextContent(/Excel/);
    expect(within(box).getByRole("link", { name: ui.signIn })).toHaveAttribute("href", "/login");
    expect(within(box).queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    if (language === "en") {
      expect(screen.getAllByRole("heading", { name: EN.box })).toHaveLength(1);
      expect(within(box).getByRole("link", { name: EN.boxLink })).toHaveAttribute("href", "/packages");
      expect(box).toHaveTextContent(EN.partOf);
      expect(box).toHaveTextContent(EN.stays);
      expect(box).toHaveTextContent(/points/i);
      expect(box).toHaveTextContent(/third program/i);
    } else {
      for (const english of [EN.box, EN.partOf, EN.stays, EN.slot, "Included in"]) expect(heard(page.panel())).not.toContain(english);
      expect(heard(page.panel())).not.toMatch(EN.boxLink);
    }
    expect(heard(box)).not.toMatch(/admission|admitere|chance|șans/i);
  });

  it("has nothing about packages with the full comparison", async () => {
    signIn();
    setPackage("application_prep");
    const copy = await open(language);
    await choose(page, A, B, D);
    page.expectSelected(as(A), as(B), as(D));
    for (const program of [A, B, D]) expectParts(copy, language, page.article(as(program)), program, true);
    for (const part of [...page.slots(), ...page.articles()]) expect(heard(part)).not.toContain(PACKAGE);
    expect(textOf(page.panel())).not.toContain(EN.box);
    expect(packageLinks(page.panel())).toEqual([]);
    expect(page.downloads()).toHaveLength(3);
  });

  it("locks version 1's points in the same way", async () => {
    serveByPackage({ version: 1 });
    await openResults(language);
    const copy = await reload("/compare", language);
    await resultsShown(page);
    fireEvent.click(page.slotButton(0, ui.addProgram));
    await screen.findByRole("dialog");
    page.choose(SHOWN[0]);
    await waitFor(() => expect(page.articles()).toHaveLength(1));
    const items = breakdown(copy, page.articles()[0]);
    for (const part of SHOWN[0].components) {
      const said = heard(partItem(items, copy.comparison.components[part.id]));
      if (part.id === "field") expect(said).toMatch(/(^|\s)25[.,]0 \/ 25(\s|$)/);
      else {
        expect(said, part.id).toContain(lockName(language));
        expect(said).not.toMatch(/\d/);
      }
    }
    page.expectLockedSlot();
    page.box();
  });

  it("compares three universities as before", async () => {
    await open(language);
    await resultsShown(page);
    page.openTab("universities");
    await waitFor(() => expect(within(page.panel()).getAllByRole("button", { name: ui.addUniversity })).toHaveLength(3));
    expect(packageLinks(page.panel())).toEqual([]);
    expect(textOf(page.panel())).not.toContain(PACKAGE);
  });
});

describe("the box", () => {
  const page = freePage("en");

  it("has no link to sign in for a student who is signed in", async () => {
    signIn();
    await open();
    await resultsShown(page);
    expect(within(page.box()).queryByRole("link", { name: UI.en.signIn })).toBeNull();
    page.expectLockedSlot();
    expect(page.downloads()).toEqual([]);
  });

  it("is not there without results", async () => {
    await openSite("/compare");
    await screen.findByText(UI.en.takeQuiz);
    expect(packageLinks(page.panel())).toEqual([]);
    expect(textOf(page.panel())).not.toContain(PACKAGE);
  });

  it("leads through signing in back to the comparison, complete for a student who has the package", async () => {
    setPackage("decision_clarity"); // of the account, which nobody has signed in to yet
    const copy = await takeQuizzes("full");
    await goTo("/compare");
    await choose(page, A, B);
    fireEvent.click(within(page.box()).getByRole("link", { name: UI.en.signIn }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/compare");
    await waitFor(() => expect(page.pageHeading()).toHaveFocus());
    await waitFor(() => expectParts(copy, "en", page.article(as(A)), A, true));
    page.expectSelected(as(A), as(B));
    expect(server.requests(SUBMIT_FULL)).toHaveLength(1);
  });
});

// --- The package changes: no new quiz and no reload ---

describe("when the package changes", () => {
  const page = freePage("en");
  const requests = () => server.requests(LATEST).map(({ method }) => method!.toUpperCase());
  const saved = () => waitFor(() => expect(requests()).toContain("PUT"));

  it("in checkout, saved results become complete and the programs stay selected", async () => {
    signIn();
    const copy = await takeQuizzes("full");
    await saved();
    await goTo("/compare");
    await choose(page, B, D);
    await buyInCheckout(copy);
    await goTo("/compare");
    await waitFor(() => expectParts(copy, "en", page.article(as(D)), D, true));
    page.expectSelected(as(B), as(D)); // the third place is a button again
    expect(packageLinks(page.panel())).toEqual([]);
    expect(page.downloads()).toHaveLength(3);
    expect(server.requests(SUBMIT_FULL)).toHaveLength(1);
    // Also after a reload: the tab has the complete ones.
    expect(JSON.parse(sessionStorage.getItem(TAB_KEY)!).comparison.access).toBe("full");
  });

  /** The account has older results: version 1's. */
  const older = () => {
    server.account = { saved_at: SAVED_AT, comparison: fullQuizResponse().comparison, snapshot: FRESH_SNAPSHOT } as typeof server.account;
  };

  it("in checkout, unsaved results are saved first and never replaced by older ones", async () => {
    signIn();
    older();
    server.failures[`PUT ${LATEST}`] = { status: 500 };
    const copy = await takeQuizzes("full");
    await saved();
    await goTo("/compare");
    await choose(page, A);
    delete server.failures[`PUT ${LATEST}`];
    const before = requests().length;
    await buyInCheckout(copy);
    await goTo("/compare");
    await waitFor(() => expectParts(copy, "en", page.article(as(A)), A, true));
    expect(requests()[before]).toBe("PUT");
    expect(server.account!.comparison).toMatchObject({ schema_version: "2" });
    expect(textOf(page.panel())).not.toContain(SHOWN[0].program_name);
    expect(textOf(page.panel())).toContain(UI.en.savedOn.split("{date}")[0]);
  });

  it("in checkout, results that still cannot be saved stay as they are", async () => {
    signIn();
    older();
    server.failures[`PUT ${LATEST}`] = { status: 500 };
    const copy = await takeQuizzes("full");
    await saved();
    await goTo("/compare");
    await choose(page, A);
    const before = requests().length;
    await buyInCheckout(copy);
    await waitFor(() => expect(requests().slice(before)).toContain("PUT"));
    await goTo("/compare");
    await resultsShown(page);
    expect(names(page)).toEqual([A.program_name]);
    expect(textOf(page.panel())).toContain(UI.en.notSaved);
    expect(server.account!.comparison).toMatchObject({ schema_version: "1" });
  });

  it("an answer from before the change that arrives late does not keep the comparison basic", async () => {
    signIn();
    const complete = comparisonOf(fullResponseV2());
    const answers: ((comparison: unknown) => void)[] = [];
    server.replies[`GET ${LATEST}`] = () => new Promise((resolve) => {
      answers.push((comparison) => resolve({ saved_at: SAVED_AT, snapshot: FRESH_SNAPSHOT, comparison }));
    });
    await openSite("/compare");
    await waitFor(() => expect(answers).toHaveLength(1));
    setPackage("decision_clarity");
    window.dispatchEvent(new CustomEvent("packageUpdated"));
    // The page may ask again at once or after the first answer.
    await new Promise((resolve) => setTimeout(resolve, 50));
    answers[0](basicComparison(complete));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await waitFor(() => expect(answers.length).toBeGreaterThan(1));
    answers.slice(1).forEach((answer) => answer(complete));
    await waitFor(() => expect(page.downloads()).toHaveLength(3));
    expect(packageLinks(page.panel())).toEqual([]);
  });

  it("on the account page, the first two of three stay and the third is kept for later", async () => {
    signIn();
    setPackage("decision_clarity");
    const copy = await takeQuizzes("full");
    await goTo("/compare");
    await choose(page, A, B, D);
    await leaveOnAccountPage(copy);
    await goTo("/compare");
    await waitFor(() => expect(names(page)).toEqual([A.program_name, B.program_name]));
    expectParts(copy, "en", page.article(as(A)), A, false);
    page.expectLockedSlot();
    page.box();
    expect(page.downloads()).toEqual([]);
    expect(server.requests(SUBMIT_FULL)).toHaveLength(1);

    await buyInCheckout(copy);
    await goTo("/compare");
    await waitFor(() => expect(names(page)).toEqual([A, B, D].map(({ program_name }) => program_name)));
  });

  it("removing one of the two moves the kept third up", async () => {
    signIn();
    setPackage("decision_clarity");
    const copy = await takeQuizzes("full");
    await goTo("/compare");
    await choose(page, A, B, D);
    await leaveOnAccountPage(copy);
    await goTo("/compare");
    await waitFor(() => expect(names(page)).toEqual([A.program_name, B.program_name]));
    fireEvent.click(page.slotButton(0, page.named("remove", as(A))));
    await waitFor(() => expect(names(page)).toEqual([B.program_name, D.program_name]));
    fireEvent.click(page.slotButton(1, page.named("remove", as(D))));
    await waitFor(() => expect(names(page)).toEqual([B.program_name]));
    expect(page.slotButton(1, page.ui.addProgram)).toBeEnabled();
    page.expectLockedSlot();
  });
});

/** The tests' own answers agree with the contract, by hand. */
it("a basic answer of the tests has the lists and no other points", () => {
  const complete = comparisonOf(fullResponseV2());
  const basic = basicComparison(complete);
  const program = basic.programs[3] as ProgramV2 & { fit: unknown };
  expect(program.fit).toEqual({ matches: ["cost", "activities", "country"], mismatches: ["career_goal", "support", "theory_practice"] });
  expect(program.components.filter(({ points }) => points !== null).map(({ id }) => id)).toEqual(["field"]);
  expect(program.components.find(({ id }) => id === "city")).toEqual({ id: "city", group: "location", points: null, max_points: null, status: "unknown" });
});
