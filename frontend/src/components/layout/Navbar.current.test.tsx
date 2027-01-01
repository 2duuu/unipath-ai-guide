/** The header marks the link to the open page (docs/decisions/0039-new-look.md). */
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { expectPath, openSite, textOf, type Copy } from "@/test/quizResults";
import { openMobileMenu, student } from "@/test/services";

const PAGES = [["/", "home"], ["/how-it-works", "howItWorks"], ["/packages", "packages"], ["/universities", "universities"], ["/contact", "contact"]] as const;
const marked = (root: ParentNode = document) => [...root.querySelectorAll("nav [aria-current], [aria-current]")]
  .filter((each) => each.closest("nav")).map((each) => `${each.getAttribute("aria-current")}: ${textOf(each)}`);

describe.each(LANGUAGES)("the open page in the header in %s", (language) => {
  it.each(PAGES)("%s is marked in the wide header and in the mobile menu, and nothing else is", async (path, key) => {
    student("free");
    const copy = await openSite(path, language);
    const mark = `page: ${copy.nav[key]}`;
    expect(marked()).toEqual([mark]);
    const menu = await openMobileMenu(copy);
    expect(marked(menu)).toEqual([mark]);
    expect(marked()).toEqual([mark, mark]);
  });
});

const follow = (copy: Copy, key: (typeof PAGES)[number][1]) =>
  fireEvent.click(screen.getAllByRole("link", { name: copy.nav[key] }).find((each) => each.closest("nav"))!);

it("moves the mark to the page that is opened, and has none on the quiz", async () => {
  const copy = await openSite("/");
  for (const [path, key] of [...PAGES].reverse()) {
    follow(copy, key);
    await expectPath(path);
    await waitFor(() => expect(marked()).toEqual([`page: ${copy.nav[key]}`]));
  }
  fireEvent.click(screen.getByRole("link", { name: copy.nav.startQuiz }));
  await expectPath("/quiz");
  await waitFor(() => expect(marked()).toEqual([]));
});
