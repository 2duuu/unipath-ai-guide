/**
 * The results and the comparison have no locks: everyone, signed out included, sees the points of every part and compares two
 * programs (docs/decisions/0040-two-packages.md, "The comparison"). The limit: Compare.limit.test.tsx. Everything is real except HTTP. Files: Quiz.exports.test.tsx.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { dictionaries } from "@/i18n";
import { LANGUAGES, SHOWN, fullQuizResponse, type Language } from "@/test/comparisonFixtures";
import { PROGRAMS_V2, comparisonOf, fullResponseV2, pointsPattern, type ProgramV2 } from "@/test/comparisonV2";
import {
  FRESH_SNAPSHOT, PACKAGE_INFO, SAVED_AT, TAB_KEY, comparison, openResults, openSite, packageInfo, reload, server, textOf, type Copy,
} from "@/test/quizResults";
import { KINDS, card, openResultsV2, response, type Part, type V2Result } from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

type Item = Parameters<ReturnType<typeof comparison>["named"]>[1];
const as = (item: unknown) => item as Item;
const [A, B] = PROGRAMS_V2;
const WHO = ["signed out", "free"] as const;
const arrive = (who: (typeof WHO)[number]) => {
  if (who === "signed out") return;
  localStorage.setItem("access_token", "synthetic-access");
  server.replies[PACKAGE_INFO] = packageInfo("free");
};
const ALL = LANGUAGES.flatMap((language) => WHO.map((who) => ({ language, who })));
/** What the comparison of an account holds and the server answers. */
const accountHas = (given: object) => {
  server.account = { saved_at: SAVED_AT, comparison: given, snapshot: FRESH_SNAPSHOT } as unknown as typeof server.account;
};

/** What the page itself, without the header and the footer, says or shows about packages and locks. Only the third place and, with two
 * programs in the PDF, its limit lead to them. */
function expectNoLocks(links = 0) {
  const own = [...document.querySelectorAll<HTMLElement>("main, .quiz-container")];
  expect(own).not.toEqual([]);
  for (const part of own) {
    expect(part.querySelectorAll("a[href^='/packages']"), "links to the packages").toHaveLength(links);
    expect(part.querySelectorAll("svg.lucide-lock"), "locks").toHaveLength(0);
    expect(textOf(part)).not.toMatch(/Choose Confidently|Included in|Inclus în|full comparison|comparația completă/i);
    expect(textOf(part)).not.toMatch(/\bnull\b|undefined|\bNaN\b/);
  }
}

describe.each(ALL)("for a student who is $who, in $language", ({ language, who }) => {
  const page = comparison(language);
  const { ui } = page;
  beforeEach(() => arrive(who));

  it.each(KINDS)("the results of the %s quiz have the points of every part", async (kind) => {
    const reply = response(kind);
    const copy = await openResultsV2(kind, reply, language);
    const { allCriteria, parts, pointsOf } = v2Copy(copy);
    const number = (value: number) => value.toLocaleString(copy.meta.locale, { maximumFractionDigits: 1 });
    for (const result of [...reply.matches, ...reply.unranked] as V2Result[]) {
      fireEvent.click(within(card(result)).getByText(allCriteria));
      const rows = [...card(result).querySelectorAll("tbody tr")].map(textOf);
      for (const { id, status, points, max_points } of (result.components as Part[]).filter((each) => each.status === "scored")) {
        expect(rows.filter((row) => row.startsWith(parts[id]) && row.includes(pointsOf(number(points!), number(max_points)))), `${id}, ${status}`).toHaveLength(1);
      }
    }
    expectNoLocks();
  });

  it("the comparison has the points of every part and the files", async () => {
    await openResultsV2("full", fullResponseV2(), language);
    // Two at once need an account (Compare.counted.test.tsx).
    const programs = who === "free" ? [A, B] : [A];
    for (const program of programs) fireEvent.click(screen.getByRole("button", { name: page.named("add", as(program)) }));
    await page.openCompare();
    await waitFor(() => page.expectSelected(...programs.map(as)));
    for (const program of programs) expectPoints(page.article(as(program)), program, language);
    for (const name of [ui.pdf, ui.excel]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expectNoLocks(who === "free" ? 2 : 1);
  });

  it("version 1's comparison has them too", async () => {
    await openResults(language);
    const copy = dictionaries[language];
    const programs = SHOWN.slice(0, who === "free" ? 2 : 1);
    page.add(...programs);
    await page.openCompare();
    page.expectSelected(...programs);
    const text = textOf(page.article(SHOWN[0]));
    const scored = SHOWN[0].components.filter(({ points, max_points }) => points !== null && max_points > 0);
    expect(scored.length).toBeGreaterThan(3);
    for (const { id, points, max_points } of scored) {
      const written = points!.toLocaleString(copy.meta.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      expect(text, id).toContain(`${copy.comparison.components[id]} ${written} / ${max_points}`);
    }
    expect(screen.getByRole("button", { name: ui.pdf })).toBeInTheDocument();
    expectNoLocks(who === "free" ? 2 : 1);
  });
});

function expectPoints(article: HTMLElement, { components }: ProgramV2, language: Language) {
  const items = within(article).getAllByRole("listitem").map(textOf);
  for (const part of components.filter(({ status }) => status === "scored")) {
    expect(items.filter((item) => pointsPattern(part as Part, language).test(item)), part.id).not.toEqual([]);
  }
}

// --- What a tab kept from before ---

describe("a comparison that a tab kept from before", () => {
  const page = comparison();
  const { ui } = page;
  const complete = () => comparisonOf(fullResponseV2());
  /** Only the field has points, as a free student got it before. */
  const basic = () => {
    const given = complete();
    return {
      ...given, access: "basic",
      programs: given.programs.map((program) => ({
        ...program, fit: { matches: [], mismatches: [] },
        components: program.components.map((part) =>
          (part.id === "field" || part.status !== "scored" ? part : { ...part, points: null, max_points: null, locked: true })),
      })),
    };
  };
  const keep = (given: object, account: number | null = null) =>
    sessionStorage.setItem(TAB_KEY, JSON.stringify({ comparison: given, snapshot: "synthetic.snapshot.before", account, savedAt: null }));
  const isOffered = (copy: Copy) => waitFor(() => {
    expect(copy).toBeDefined();
    expect(page.slots()).toHaveLength(3);
  });

  it("is dropped when it has no points", async () => {
    keep(basic());
    await openSite("/compare");
    await waitFor(() => expect(page.panel()).toHaveTextContent(ui.takeQuiz));
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
    expectNoLocks();
  });

  it("is dropped for a signed-in student, whose account has the complete one", async () => {
    arrive("free");
    accountHas(complete());
    keep(basic());
    await isOffered(await openSite("/compare"));
    fireEvent.click(page.slotButton(0, ui.addProgram));
    await screen.findByRole("dialog");
    page.choose(as(A));
    await waitFor(() => expect(page.articles()).toHaveLength(1));
    expectPoints(page.article(as(A)), A, "en");
    expect(server.requests("/api/quiz/latest-results", "PUT"), "the old one is not saved").toEqual([]);
    expectNoLocks(1);
  });

  it.each([["full", { access: "full" }], ["none, as the server answers now", {}]])("stays when its access is %s", async (_case, access) => {
    keep({ ...fullQuizResponse().comparison, ...access });
    await isOffered(await openSite("/compare"));
    await isOffered(await reload("/compare"));
    expect(sessionStorage.getItem(TAB_KEY)).toContain("synthetic.snapshot.before");
  });
});
