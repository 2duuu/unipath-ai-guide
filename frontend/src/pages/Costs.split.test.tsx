/**
 * "What you pay for" on an open estimate: each part of the year and its share (docs/decisions/0036-cost-calculator.md, "The split").
 * Everything is real except HTTP and the clock. The shares themselves: src/lib/costSplit.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { resetClock } from "@/test/applications";
import { textOf } from "@/test/quizResults";
import { main, page } from "@/test/training";
import { COST_TEXT, EXAMPLE, atLeast, content, enter, live, money, openSaved, paid, signedIn, startClock, totalRegion, withCosts } from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const table = (language: Language = "en") => page().getByRole("table", { name: COST_TEXT[language].split.title });
/** Each row under the names of the columns, as text. */
const rows = (language: Language = "en") => within(table(language)).getAllByRole("row").slice(1).map(textOf);
const percent = (share: number) => new RegExp(`(?<!\\d)${share}\\s?%`);

describe.each(LANGUAGES)("what the student pays for in %s", (language) => {
  const text = COST_TEXT[language];
  const [home, food, transport, university, other] = text.groups;

  it("is a table with each part, its amount in the year and its share", async () => {
    await openSaved(EXAMPLE, language);
    expect(page().getByRole("heading", { level: 2, name: text.split.title })).toBeInTheDocument();
    expect(within(table(language)).getAllByRole("columnheader").map(textOf)).toEqual(text.split.columns);
    const [first, second, third, fourth, fifth, last, ...more] = rows(language);
    expect(more).toEqual([]);
    // 6,500 and 2,000 of 8,500: 76.47 and 23.53. The ticket and the tuition are missing, and the rest is not paid.
    for (const [row, name, amount, share] of [[first, home, 6500, 76], [second, food, 2000, 24]] as const) {
      expect(row.startsWith(name), row).toBe(true);
      expect(row).toContain(money(language, amount));
      expect(row).toMatch(percent(share));
    }
    for (const [row, name] of [[third, transport], [fourth, university]]) {
      expect(row.startsWith(name), row).toBe(true);
      expect(row).toContain(text.split.notKnown);
      expect(row).not.toMatch(/\d/);
    }
    expect(fifth.startsWith(other), fifth).toBe(true);
    expect(last.startsWith(text.split.together), last).toBe(true);
    expect(last).toContain(atLeast(language, 8500));
    expect(textOf(main())).toContain(text.split.onlyKnown);

    // It follows what is typed, and without a gap the sentence is gone.
    enter(language, "transport", "50");
    enter(language, "tuition", "1400");
    await waitFor(() => expect(rows(language)[5]).toContain(money(language, 10_000)));
    expect(rows(language)[3]).toMatch(percent(14));
    expect(textOf(main())).not.toContain(text.split.onlyKnown);
  });

  it("says that a very small part is under 1%", async () => {
    await openSaved(withCosts({ ...EXAMPLE.homes.campus, ...EXAMPLE.costs, materials: paid("year", 5) }), language);
    const row = rows(language)[3];
    expect(row).toContain(text.split.under);
    expect(row).not.toMatch(percent(0));
  });

  it("is only a sentence without any amount", async () => {
    await openSaved(content(), language);
    expect(textOf(main())).toContain(text.split.empty);
    expect(page().queryByRole("table", { name: text.split.title })).toBeNull();
    enter(language, "food", "200");
    await waitFor(() => expect(table(language)).toBeInTheDocument());
    expect(textOf(main())).not.toContain(text.split.empty);
  });
});

it("stands below the totals and the ways to live, and has no home for a student at home", async () => {
  await openSaved(EXAMPLE);
  for (const before of [totalRegion(), page().getByRole("table", { name: COST_TEXT.en.compare })]) {
    expect(before.compareDocumentPosition(table()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  live("en", "home");
  enter("en", "food", "100");
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(rows()[0]).toMatch(/^Food/);
});
