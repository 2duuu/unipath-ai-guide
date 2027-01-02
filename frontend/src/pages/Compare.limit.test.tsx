/**
 * How many programs or universities a student compares side by side: 2 when signed out or free, 3 with a package
 * (docs/decisions/0040-two-packages.md, "Side by side"). Everything is real except HTTP and the PDF's builder.
 * The server's own limit: backend/tests/core/test_comparison_export.py.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, SHOWN, UNIVERSITIES, exportOf, type Language, type University } from "@/test/comparisonFixtures";
import {
  EXPORT, PACKAGE_INFO, click, comparison, openResults, openSite, packageInfo, packageLinks, server, statusText, textOf,
} from "@/test/quizResults";
import { PAID, student, type Tier } from "@/test/services";
import servicesText from "@/test/servicesText.json";

const builders = vi.hoisted(() => ({ pdf: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));

const [A, B, C, D] = SHOWN;
const [NORTH, SMALL, TEI, SOUTH] = UNIVERSITIES;
const KINDS = ["programs", "universities"] as const;
type Kind = (typeof KINDS)[number];
type Item = (typeof SHOWN)[number] | University;
const ITEMS = { programs: [A, B, C, D], universities: [NORTH, SMALL, TEI, SOUTH] };
const WHO = ["signed out", "free"] as const;
const ALL = LANGUAGES.flatMap((language) => WHO.map((who) => ({ language, who })));
const arrive = (who: (typeof WHO)[number]) => who === "free" && student("free");

/** The page on one of its tabs, in one language. Programs need the results of the quiz. */
function site(language: Language = "en") {
  const page = comparison(language);
  const choosing = { programs: page.ui.addProgram, universities: page.ui.addUniversity };
  return {
    ...page,
    openTabOf: async (kind: Kind) => {
      if (kind === "programs") {
        await openResults(language);
        await page.openCompare();
      } else await openSite("/compare?tab=universities", language);
      await waitFor(() => page.expectSelected());
    },
    fill: async (kind: Kind, from: number, ...items: Item[]) => {
      for (const [index, item] of items.entries()) {
        fireEvent.click(page.slotButton(from + index, choosing[kind]));
        await screen.findByRole("dialog");
        await waitFor(() => page.choose(item));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      }
    },
  };
}
/** The package changes while the site is open, as after checkout or on the account page. */
const changePackage = (tier: Tier) => act(async () => {
  server.replies[PACKAGE_INFO] = packageInfo(tier);
  window.dispatchEvent(new CustomEvent("packageUpdated"));
});

/** The message about the limit says the number and, below its text, what a package adds. */
function expectOffer(alert: HTMLElement, text: string, refused: string, language: Language) {
  expect(alert).toHaveTextContent(text);
  const links = packageLinks(alert);
  expect(links.map(textOf)).toEqual([servicesText[language].thirdPlace]);
  expect(textOf(alert).indexOf(servicesText[language].thirdPlace)).toBeGreaterThan(textOf(alert).indexOf(refused));
}

describe.each(ALL)("a student who is $who, in $language,", ({ language, who }) => {
  const page = site(language);
  const { ui, named, add, compareLink, expectAdded, expectSelected, openCompare } = page;
  beforeEach(() => arrive(who));

  it("compares two programs, and a third one or the third place leads to the packages", async () => {
    await openResults(language);
    add(A, B);
    expect(compareLink(2)).toHaveAccessibleName(`${ui.comparePrograms} (2 ${ui.of} 2)`);
    expect(statusText()).toMatch(new RegExp(`\\b2 ${ui.of} 2\\b`));
    add(C);
    const alert = screen.getByRole("alert");
    expectOffer(alert, ui.limit.replace("{n}", "2"), C.program_name, language);
    expectAdded(SHOWN, A, B);
    fireEvent.click(within(alert).getByRole("button", { name: named("replace", B) }));
    expectAdded(SHOWN, A, C);
    await openCompare();
    expectSelected(A, C);
    expect(textOf(page.panel())).toMatch(/(up to|cel mult) 2 /);
    expect(textOf(page.panel())).not.toMatch(/(up to|cel mult) 3 /);
  });

  it("compares two universities on their tab", async () => {
    await page.openTabOf("universities");
    expect(textOf(page.panel())).toMatch(/(up to|cel mult) 2 /);
    await page.fill("universities", 0, NORTH, TEI);
    expectSelected(NORTH, TEI);
  });

  it("compares two universities from the list", async () => {
    await openSite("/universities", language);
    await screen.findByRole("heading", { name: NORTH.name });
    const press = (university: University) => fireEvent.click(screen.getByRole("button", { name: named("add", university) }));
    [NORTH, SMALL, TEI].forEach(press);
    const alert = screen.getByRole("alert");
    expectOffer(alert, ui.limitUniversities.replace("{n}", "2"), TEI.name, language);
    fireEvent.click(within(alert).getByRole("button", { name: ui.keep }));
    fireEvent.click(screen.getByRole("link", { name: `${ui.compareUniversities} (2 ${ui.of} 2)` }));
    await waitFor(() => expectSelected(NORTH, SMALL));
  });
});

// The places and the counts with a package are in Quiz.comparison, Compare and Faculties.compare.test.tsx too.
describe.each(PAID)("a student with %s", (tier) => {
  it.each(LANGUAGES)("compares three, and nothing leads to the packages, in %s", async (language) => {
    student(tier);
    const page = site(language);
    await openResults(language);
    page.add(A, B, C, D);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(page.ui.limit.replace("{n}", "3"));
    expect(packageLinks(alert)).toEqual([]);
    await page.openCompare();
    page.expectSelected(A, B, C);
    expect(textOf(page.panel())).not.toContain(servicesText[language].thirdPlace);
    page.openTab("universities");
    await waitFor(() => page.expectSelected());
  });
});

describe("the package is not known", () => {
  const { expectSelected, slots, ui } = site();
  const expectThree = () => waitFor(() => expect(within(slots()[2]).getByRole("button", { name: ui.addUniversity })).toBeEnabled());

  it.each([500, undefined])("so the limit stays 2 when asking for it fails with status %s", async (status) => {
    student("application_prep");
    server.failures[PACKAGE_INFO] = { status };
    await openSite("/compare?tab=universities");
    await waitFor(() => expectSelected());
    expect(server.fetched.some((url) => url.endsWith(PACKAGE_INFO))).toBe(true);
    delete server.failures[PACKAGE_INFO];
    await changePackage("application_prep");
    await expectThree();
  });

  it("so the limit is 2 until the answer comes", async () => {
    student("application_prep");
    let answer!: (info: unknown) => void;
    server.replies[PACKAGE_INFO] = new Promise((resolve) => (answer = resolve));
    await openSite("/compare?tab=universities");
    await waitFor(() => expectSelected()); // the third place leads to the packages
    await act(async () => answer(packageInfo("application_prep")));
    await expectThree();
  });
});

describe.each(KINDS)("when the package changes, of the chosen %s", (kind) => {
  const page = site();
  const { expectSelected, slotButton, named } = page;
  const [first, second, third] = ITEMS[kind];
  const remove = (item: Item, position: number) => fireEvent.click(slotButton(position, named("remove", item)));

  it("the third one is kept while there are two places", async () => {
    student("free");
    await page.openTabOf(kind);
    await page.fill(kind, 0, first, second);
    await changePackage("guided_support");
    await waitFor(() => expectSelected(first, second)); // with a place that can be filled
    await page.fill(kind, 2, third);
    expectSelected(first, second, third);

    await changePackage("free");
    await waitFor(() => expectSelected(first, second));
    await changePackage("application_prep");
    await waitFor(() => expectSelected(first, second, third));
  });

  it("the hidden one takes the place of one that is removed", async () => {
    student("application_prep");
    await page.openTabOf(kind);
    await page.fill(kind, 0, first, second, third);
    await changePackage("free");
    await waitFor(() => expectSelected(first, second));
    remove(first, 0);
    await waitFor(() => expectSelected(second, third));
    remove(third, 1);
    await waitFor(() => expectSelected(second));
  });
});

describe("the PDF after the package ended", () => {
  beforeEach(() => {
    builders.pdf.mockReset().mockResolvedValue(new Blob(["pdf"]));
    server.replies[EXPORT] = exportOf("pdf");
    URL.createObjectURL = vi.fn(() => "blob:synthetic");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    delete (URL as Partial<typeof URL>).createObjectURL;
    delete (URL as Partial<typeof URL>).revokeObjectURL;
  });

  it("has the two programs that are shown, without the hidden one, which the server would refuse", async () => {
    student("application_prep");
    const page = site();
    await openResults();
    page.add(A, B, C);
    await page.openCompare();
    await changePackage("free");
    await waitFor(() => page.expectSelected(A, B));
    click(page.ui.pdf);
    await waitFor(() => expect(server.requests(EXPORT)).toHaveLength(1));
    expect(JSON.parse(server.requests(EXPORT)[0].data).program_ids.sort()).toEqual([A.program_id, B.program_id].sort());
  });
});
