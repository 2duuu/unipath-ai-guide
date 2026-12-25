/**
 * The results of both quizzes for a free student and with the package (docs/decisions/0027-free-and-full-comparison.md,
 * "The pages"). The server gives a free student no points of a locked part, so nothing here depends on hiding them.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PROGRAMS_V2, TEXT_V2, fullResponseV2, listsOf, type ProgramV2 } from "@/test/comparisonV2";
import {
  EN, PACKAGE, buyInCheckout, goTo, heard, leaveOnAccountPage, packageLinks, serveByPackage, setPackage, signIn, takeQuizzes,
} from "@/test/freeComparison";
import { UI, comparison, openResults, server, statusText, textOf, type Copy } from "@/test/quizResults";
import {
  KINDS, SUBMIT_FULL, card, findResults, pageText, partsUnder, resultsTitle, response, type Kind, type Part, type V2Result,
} from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

const BOTH = KINDS.flatMap((kind) => LANGUAGES.map((language) => ({ kind, language })));
/** The complete results, to compare with. */
const complete = (kind: Kind) => (kind === "quick" ? response("quick") : fullResponseV2());
const resultsOf = (kind: Kind) => { const { matches, unranked } = complete(kind); return [...matches, ...unranked]; };

/** The rows of "All criteria" by part. */
function criteria(copy: Copy, result: V2Result) {
  const inside = card(result);
  const { allCriteria, parts } = v2Copy(copy);
  const details = within(inside).getByText(allCriteria).closest("details")!;
  if (!details.open) fireEvent.click(within(inside).getByText(allCriteria));
  details.open = true;
  const rows = [...inside.querySelectorAll<HTMLElement>("tbody tr")];
  return (result.components as Part[]).filter(({ status }) => status !== "not_asked").map((part, index) => {
    expect(textOf(rows[index]), part.id).toContain(parts[part.id]);
    const cell = rows[index].querySelector("td")!;
    return { part, cell, text: heard(cell) };
  });
}
const pointsOf = (copy: Copy, { points, max_points }: Part) => {
  const number = (value: number) => value.toLocaleString(copy.meta.locale, { maximumFractionDigits: 1 });
  return v2Copy(copy).pointsOf(number(points!), number(max_points));
};
function expectLocks(copy: Copy, language: Language, result: V2Result) {
  for (const { part, cell, text } of criteria(copy, result)) {
    if (part.status === "unknown") {
      expect(text, part.id).toContain(TEXT_V2[language].unknown);
      expect(text, "missing data is never sold").not.toContain(PACKAGE);
      expect(cell.querySelector("svg")).toBeNull();
    } else if (part.id === "field") {
      expect(text).toContain(pointsOf(copy, part));
      expect(text).not.toContain(PACKAGE);
    } else {
      expect(text, part.id).toContain(language === "en" ? EN.lockInResults : PACKAGE);
      expect(text, "no number, not even 0").not.toMatch(/\d/);
      expect(text).not.toMatch(/null|undefined|NaN/);
      expect(cell.querySelector("svg"), "a lock").not.toBeNull();
    }
  }
}
function expectAllPoints(copy: Copy, language: Language, result: V2Result) {
  for (const { part, text } of criteria(copy, result)) {
    expect(text, part.id).toContain(part.status === "unknown" ? TEXT_V2[language].unknown : pointsOf(copy, part));
  }
  expect(textOf(card(result))).not.toContain(PACKAGE);
  expect(packageLinks(card(result))).toEqual([]);
}
beforeEach(() => serveByPackage());

describe.each(BOTH)("a signed-out student's $kind results in $language", ({ kind, language }) => {
  it("have the points of the field, a lock at the others and a link to the packages below the table", async () => {
    const copy = await takeQuizzes(kind, language);
    for (const result of resultsOf(kind)) {
      expectLocks(copy, language, result);
      const [link, ...others] = packageLinks(card(result));
      expect(link, "a link to the packages").toBeDefined();
      expect(others).toEqual([]);
      expect(card(result).querySelector("table")!.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    if (language === "ro") expect(pageText()).not.toMatch(/In Choose Confidently|Included in|See the/);
  });

  it("have the same index, coverage and lists as with the package", async () => {
    const copy = await takeQuizzes(kind, language);
    const texts = v2Copy(copy);
    for (const result of resultsOf(kind)) {
      const inside = textOf(card(result));
      if (result.rank !== null) expect(inside).toContain(texts.score(Math.round(result.match_score)));
      expect(inside).toContain(texts.coverage(result.coverage.known, result.coverage.answered));
      const lists = listsOf(result as unknown as ProgramV2);
      for (const list of ["matches", "mismatches", "unknowns"] as const) expect(partsUnder(copy, result, list), list).toEqual(lists[list]);
      for (const notice of result.notices) expect(inside).toContain(texts.notices[notice]);
    }
  });

  it("are as today with the package", async () => {
    signIn();
    setPackage("decision_clarity");
    const copy = await takeQuizzes(kind, language);
    for (const result of resultsOf(kind)) expectAllPoints(copy, language, result);
  });
});

it("a signed-in free student gets the same as a signed-out one", async () => {
  signIn();
  const copy = await takeQuizzes("full");
  expect(server.requests(SUBMIT_FULL).at(-1)!.headers.get("Authorization")).toBe("Bearer new-token");
  for (const result of resultsOf("full")) expectLocks(copy, "en", result);
});

// --- Choosing what to compare ---

const [A, B, C] = PROGRAMS_V2;
type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
const named = (item: unknown) => item as Named;

describe.each(LANGUAGES)("the limit of two programs in %s", (language) => {
  const { ui, named: nameOf } = comparison(language);
  const press = (action: "add" | "remove", program: ProgramV2) =>
    fireEvent.click(screen.getByRole("button", { name: nameOf(action, named(program)) }));
  const link = (count: number, max: number) => screen.queryByRole("link", { name: `${ui.comparePrograms} (${count} ${ui.of} ${max})` });

  it("is said everywhere, offers to replace one and names the package for a third", async () => {
    await takeQuizzes("full", language);
    expect(link(0, 2)).toHaveAttribute("href", "/compare");
    press("add", A);
    press("add", B);
    expect(statusText()).toContain(`2 ${ui.of} 2`);
    press("add", C);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent(ui.limit.replace("3", "2"));
    expect(alert).toHaveTextContent(PACKAGE);
    expect(packageLinks(alert)).toHaveLength(1);
    fireEvent.click(within(alert).getByRole("button", { name: nameOf("replace", named(A)) }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(link(2, 2)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: nameOf("remove", named(C)) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: nameOf("add", named(A)) })).toBeInTheDocument();
  });

  it("is three with the package, and says nothing about packages", async () => {
    signIn();
    setPackage("guided_support");
    await takeQuizzes("full", language);
    for (const program of [A, B, C, PROGRAMS_V2[3]]) press("add", program);
    expect(link(3, 3)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(ui.limit);
    expect(screen.getByRole("alert")).not.toHaveTextContent(PACKAGE);
  });

  it("stays three for universities", async () => {
    await takeQuizzes("quick", language);
    const add = () => screen.getAllByRole("button", { name: new RegExp(`^${ui.add}: `) });
    const possible = add().length;
    expect(possible).toBeGreaterThanOrEqual(3);
    for (let count = 1; count <= 3; count++) fireEvent.click(add()[0]);
    expect(screen.getByRole("link", { name: `${ui.compareUniversities} (3 ${ui.of} 3)` })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

});

it.each(LANGUAGES)("the limit holds for version 1's results too in %s", async (language) => {
  serveByPackage({ version: 1 });
  await openResults(language);
  expect(screen.getByRole("link", { name: `${UI[language].comparePrograms} (0 ${UI[language].of} 2)` })).toBeInTheDocument();
});

// --- The package changes while the results are open ---

describe.each(LANGUAGES)("getting the package in checkout in %s", (language) => {
  it("shows the points on the full quiz's results without a new quiz", async () => {
    signIn();
    const copy = await takeQuizzes("full", language);
    await buyInCheckout(copy);
    await goTo("/quiz");
    await findResults(copy, "full");
    const [first] = resultsOf("full");
    await waitFor(() => expectAllPoints(copy, language, first));
    for (const result of resultsOf("full")) expectAllPoints(copy, language, result);
    expect(server.requests(SUBMIT_FULL)).toHaveLength(1);
  });

  it("asks for a new quiz on the quick quiz's results, which the server does not keep", async () => {
    signIn();
    const copy = await takeQuizzes("quick", language);
    for (const result of resultsOf("quick")) expectLocks(copy, language, result);
    expect(pageText()).not.toContain(EN.again);
    await buyInCheckout(copy);
    await goTo("/quiz");
    await screen.findByRole("heading", { level: 1, name: resultsTitle(copy, "quick") });
    const [first, ...others] = resultsOf("quick");
    const expectAgain = (result: V2Result) => {
      const rows = criteria(copy, result);
      for (const { part, text, cell } of rows.filter((row) => row.part.status === "scored" && row.part.id !== "field")) {
        expect(text, part.id).not.toContain(PACKAGE);
        expect(text).not.toMatch(/\d|null|undefined|NaN/);
        expect(cell.querySelector("svg.lucide-lock")).toBeNull();
      }
      expect(rows.find(({ part }) => part.id === "field")!.text).toContain(pointsOf(copy, rows.find(({ part }) => part.id === "field")!.part));
      expect(packageLinks(card(result))).toEqual([]);
      if (language === "en") expect(textOf(card(result))).toContain(EN.again);
    };
    await waitFor(() => expectAgain(first));
    others.forEach(expectAgain);
    if (language === "ro") expect(pageText()).not.toContain(EN.again);
  });
});

it("going back to the free package locks the points of the full quiz's results again", async () => {
  signIn();
  setPackage("decision_clarity");
  const copy = await takeQuizzes("full");
  await leaveOnAccountPage(copy);
  await goTo("/quiz");
  await findResults(copy, "full");
  await waitFor(() => expectLocks(copy, "en", resultsOf("full")[0]));
  for (const result of resultsOf("full")) expectLocks(copy, "en", result);
  expect(screen.getByRole("link", { name: `${UI.en.comparePrograms} (0 of 2)` })).toBeInTheDocument();
});
