/**
 * The comparison page's own controls and the universities on it (docs/contracts.md, "Comparison
 * page"). What it shows for a program is tested in Quiz.comparison.test.tsx, the downloads in
 * Quiz.exports.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  SUBMIT, UI, UNIVERSITIES_URL, address, comparison, finishQuickQuiz, openQuiz, openResults, openSite, server, statusText,
  stored, textOf, visit, visited,
} from "@/test/quizResults";
import {
  LANGUAGES, OWNERSHIP, PROGRAMS, SHOWN, TEXT, TOTAL, UNIVERSITIES, UNIVERSITY_FACTS, at, fullQuizResponse, type University,
} from "@/test/comparisonFixtures";
import { student } from "@/test/services";
import { squash } from "@/test/readFiles";

const [A, B, C, D, E] = SHOWN;
const [NORTH, SMALL, TEI, SOUTH, BARE] = UNIVERSITIES;
const UNIVERSITIES_PAGE = "/compare?tab=universities";
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "");

afterEach(() => vi.restoreAllMocks());

describe.each(LANGUAGES)("the comparison page in %s", (language) => {
  const {
    ui, named, tab, panel, slotButton, dialog, choices, choose, add, article, openCompare, openTab, expectSelected, pageHeading,
  } = comparison(language);
  const offered = (items: Parameters<typeof choices>[0]) => choices(items).map(({ item }) => item);
  const typeName = (value: string) => fireEvent.change(within(dialog()).getByLabelText(ui.search), { target: { value } });
  const openPicker = async (position: number, button: string) => {
    fireEvent.click(slotButton(position, button));
    await screen.findByRole("dialog");
    await waitFor(() => expect(dialog()).toContainElement(document.activeElement as HTMLElement));
  };
  /** Opens the universities tab and fills the slots in order. */
  const compareUniversities = async (...items: University[]) => {
    openTab("universities");
    for (const [position, item] of items.entries()) {
      await waitFor(() => slotButton(position, ui.addUniversity));
      await openPicker(position, ui.addUniversity);
      await waitFor(() => choose(item));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    expectSelected(...items);
  };

  it("has a tab for programs and one for universities, and keeps only the tab in the address", async () => {
    await openSite("/compare", language);
    expect(pageHeading()).toBeInTheDocument();
    expect(within(screen.getByRole("tablist")).getAllByRole("tab")).toEqual([tab("programs"), tab("universities")]);
    expect(tab("programs")).toHaveAttribute("aria-selected", "true");
    // Without results there is nothing to choose from or to download.
    expect(panel()).toHaveTextContent(ui.takeQuiz);
    expect(within(panel()).getByRole("link", { name: ui.goToQuiz })).toHaveAttribute("href", "/quiz");
    for (const name of [ui.addProgram, ui.pdf, ui.excel]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

    openTab("universities");
    expect(address()).toBe(UNIVERSITIES_PAGE);
    await waitFor(() => expectSelected());
    openTab("programs");
    expect(address()).toBe("/compare");
    expect(panel()).toHaveTextContent(ui.takeQuiz);
  });

  it("fills a slot from the results by rank, without what is already selected", async () => {
    await openResults(language);
    await openCompare();
    expectSelected();
    expect(within(panel()).getByText(ui.empty)).toBeInTheDocument();

    await openPicker(0, ui.addProgram);
    expect(within(dialog()).getByRole("heading", { name: ui.chooseProgram })).toBeInTheDocument();
    expect(dialog()).toHaveAccessibleName(ui.chooseProgram);
    expect(offered(PROGRAMS)).toEqual(SHOWN);
    choose(C);

    await waitFor(() => expect(slotButton(0, named("change", C))).toHaveFocus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expectSelected(C);
    expect(within(panel()).queryByText(ui.empty)).not.toBeInTheDocument();
    expect(statusText()).toContain(C.program_name);

    await openPicker(1, ui.addProgram);
    expect(offered(PROGRAMS)).toEqual([A, B, D, E]);
    choose(A);
    await waitFor(() => expect(slotButton(1, named("change", A))).toHaveFocus());
    expectSelected(C, A); // the order added
  });

  it("swaps a program in its place and announces it", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, C);
    await openCompare();
    const before = statusText();
    await openPicker(1, named("change", B));
    expect(offered(PROGRAMS)).toEqual([D, E]);
    choose(D);

    await waitFor(() => expect(slotButton(1, named("change", D))).toHaveFocus());
    expectSelected(A, D, C);
    expect(statusText()).not.toBe(before);
    expect(statusText()).toContain(D.program_name);
  });

  it("searches program and university names without regard to case and diacritics", async () => {
    await openResults(language);
    await openCompare();
    await openPicker(0, ui.addProgram);
    const cases = [
      [plain(B.program_name).toUpperCase(), [B]],
      [plain(B.university_name).toLowerCase(), [B]],
      [B.program_name, [B]],
      ["ROBOTICS", [A]],
      ["example institute", [D, E]],
      ["", SHOWN],
    ] as const;
    for (const [text, found] of cases) {
      typeName(text);
      await waitFor(() => expect(offered(PROGRAMS), text).toEqual(found));
      expect(within(dialog()).queryByText(ui.nothingFound)).not.toBeInTheDocument();
    }
    typeName("zzzz");
    expect(await within(dialog()).findByText(ui.nothingFound)).toBeInTheDocument();
    expect(offered(PROGRAMS)).toEqual([]);
  });

  it("closes the picker with Escape, changes nothing and returns to the button", async () => {
    await openResults(language);
    add(A);
    await openCompare();
    for (const [position, name] of [[0, named("change", A)], [1, ui.addProgram]] as const) {
      await openPicker(position, name);
      fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
      await waitFor(() => expect(slotButton(position, name)).toHaveFocus());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expectSelected(A);
    }
  });

  it("moves later programs up after a removal, announces it and focuses the first empty slot", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, C);
    await openCompare();
    fireEvent.click(slotButton(0, named("remove", A)));

    expectSelected(B, C);
    await waitFor(() => expect(slotButton(2, ui.addProgram)).toHaveFocus());
    await waitFor(() => expect(statusText()).toContain(A.program_name));
    fireEvent.click(slotButton(1, named("remove", C)));
    await waitFor(() => expect(slotButton(1, ui.addProgram)).toHaveFocus());
    expectSelected(B);
  });

  it("offers all universities by name, without the quiz, and works like the programs", async () => {
    await openSite(UNIVERSITIES_PAGE, language);
    expect(tab("universities")).toHaveAttribute("aria-selected", "true");
    await waitFor(() => slotButton(0, ui.addUniversity));
    await openPicker(0, ui.addUniversity);
    expect(dialog()).toHaveAccessibleName(ui.chooseUniversity);
    await waitFor(() => expect(offered(UNIVERSITIES)).toEqual(UNIVERSITIES));
    typeName(plain(SMALL.name).toUpperCase());
    await waitFor(() => expect(offered(UNIVERSITIES)).toEqual([SMALL]));
    choose(SMALL);
    await waitFor(() => expect(slotButton(0, named("change", SMALL))).toHaveFocus());
    expect(statusText()).toContain(SMALL.name);

    await openPicker(1, ui.addUniversity);
    await waitFor(() => expect(offered(UNIVERSITIES)).toEqual([NORTH, TEI, SOUTH, BARE])); // the search starts empty again
    choose(TEI);
    await waitFor(() => expectSelected(SMALL, TEI));
    await openPicker(0, named("change", SMALL));
    choose(NORTH);
    await waitFor(() => expectSelected(NORTH, TEI));
    fireEvent.click(slotButton(0, named("remove", NORTH)));
    await waitFor(() => expect(slotButton(1, ui.addUniversity)).toHaveFocus());
    expectSelected(TEI);
    expect(statusText()).toContain(NORTH.name);
  });

  it("shows the six facts of a university, without unsourced figures", async () => {
    student("application_prep");
    await openSite("/compare", language);
    await compareUniversities(NORTH, SMALL, BARE);
    const { unknown, notVerified } = TEXT[language];
    const labels = UNIVERSITY_FACTS[language];
    const values = new Map([
      [NORTH, ["Testville", OWNERSHIP[language].public, language === "en" ? "12,345" : "12.345", "1860", null, null]],
      [SMALL, ["Testville", OWNERSHIP[language].private, "900", null, null, null]],
      [BARE, [null, null, null, null, null, null]],
    ]);
    for (const [university, facts] of values) {
      let rest = textOf(article(university));
      Object.values(labels).forEach((label, index) => {
        const shown = facts[index] === null ? unknown : `${facts[index]} ${notVerified}`;
        // Each label with its own value, in the order of the contract.
        const position = rest.search(new RegExp(`${label.replace(/[()]/g, "\\$&")}:? ${shown}`));
        expect(position, `${label}: ${shown} in "${rest}"`).toBeGreaterThanOrEqual(0);
        rest = rest.slice(position + label.length);
      });
      const all = textOf(article(university));
      expect(all).not.toMatch(/4[.,]?321|37 ?%|0[.,]37|\b17\b|\b0\b|\bnull\b|undefined|NaN/);
      const websites = within(article(university)).queryAllByRole("link").map((link) => link.getAttribute("href"));
      expect(websites.filter((href) => href?.startsWith("http"))).toEqual(
        university.comparison.official_url ? [university.comparison.official_url] : []);
    }
    // On narrow screens the articles scroll inside a group that the keyboard reaches.
    expect(article(NORTH).closest("[role=group], [role=region]")).toHaveAttribute("tabindex", "0");
  });

  it("says what the results hold for each university, never as a score", async () => {
    student("application_prep");
    // Two of the five programs are at the first university, in different fields.
    server.replies[SUBMIT] = fullQuizResponse([A, B, C, { ...at(A, D), field: "business" }, E]);
    await openResults(language);
    await openCompare();
    await compareUniversities(SOUTH, NORTH, TEI);

    // Without white space, because the pieces of a sentence may be separate texts.
    const has = (university: University, text: string) => squash(article(university).textContent!).includes(squash(text));
    expect(within(article(NORTH)).getByRole("heading", { name: ui.yourMatches })).toBeInTheDocument();
    expect(has(NORTH, `2 ${ui.matchesHere}`)).toBe(true);
    expect(has(NORTH, `${ui.bestMatch}: ${A.program_name} (1 ${ui.of} ${TOTAL})`)).toBe(true);
    const { stem, business } = (await import("@/i18n")).getCopy().comparison.values.field;
    for (const field of [stem, business]) expect(has(NORTH, field)).toBe(true);
    expect(has(SOUTH, `1 ${ui.matchesHere}`)).toBe(true);
    expect(has(SOUTH, `${ui.bestMatch}: ${B.program_name} (2 ${ui.of} ${TOTAL})`)).toBe(true);
    expect(has(TEI, ui.noMatchHere)).toBe(true);
    for (const university of [SOUTH, NORTH, TEI]) {
      const shown = textOf(article(university));
      expect(shown).not.toContain(ui.score);
      expect(shown).not.toContain(ui.quizForMatches);
      expect(shown).not.toMatch(/\b0\b/);
    }
  });

  it("asks for the full quiz when only the quick one was taken", async () => {
    await finishQuickQuiz(await openQuiz(language));
    await visit("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    await compareUniversities(TEI);
    const shown = textOf(article(TEI));
    expect(shown).toContain(ui.quizForMatches);
    expect(shown).not.toContain(ui.noMatchHere);
    expect(shown).not.toContain(ui.score);
    expect(shown).not.toMatch(/\b0\b/);
  });

  it.each([500, undefined])("offers another try when the universities cannot be loaded (status %s)", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.failures[UNIVERSITIES_URL] = { status, detail: "Synthetic server text" };
    await openResults(language);
    add(A);
    await openCompare();
    openTab("universities");
    const alert = await within(panel()).findByRole("alert");
    expect(alert).not.toHaveTextContent("Synthetic server text");

    server.failures = {};
    fireEvent.click(within(alert).getByRole("button", { name: ui.tryAgain }));
    await waitFor(() => expect(within(panel()).queryByRole("alert")).not.toBeInTheDocument());
    await compareUniversities(TEI);
    openTab("programs");
    expectSelected(A); // trying again did not load the site again
  });
});

it("keeps the focus on the page while the universities are tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.failures[UNIVERSITIES_URL] = { status: 500 };
  await openSite(UNIVERSITIES_PAGE);
  const again = await screen.findByRole("button", { name: UI.en.tryAgain });
  again.focus();
  server.failures = {};
  fireEvent.click(again);
  await waitFor(() => comparison().slotButton(0, UI.en.addUniversity));
  await waitFor(() => expect(document.body).not.toHaveFocus());
});

it("opens the programs for an unknown tab", async () => {
  await openSite("/compare?tab=synthetic");
  expect(comparison().tab("programs")).toHaveAttribute("aria-selected", "true");
  expect(comparison().panel()).toHaveTextContent(UI.en.takeQuiz);
});

it("keeps the selected universities when the language changes, and stores nothing", async () => {
  await openSite(UNIVERSITIES_PAGE);
  const { slotButton, choose, expectSelected } = comparison();
  await waitFor(() => slotButton(0, UI.en.addUniversity));
  const writes = stored.length;
  fireEvent.click(slotButton(0, UI.en.addUniversity));
  await screen.findByRole("dialog");
  await waitFor(() => choose(NORTH));
  await waitFor(() => expectSelected(NORTH));
  expect(stored.slice(writes)).toEqual([]);
  expect(document.cookie).toBe("");
  expect(address()).toBe(UNIVERSITIES_PAGE);
  expect(visited.join()).not.toContain(NORTH.name);

  const { setLanguage } = await import("@/i18n");
  await act(async () => setLanguage("ro"));
  const romanian = comparison("ro");
  romanian.expectSelected(NORTH);
  expect(textOf(romanian.article(NORTH))).not.toMatch(/Unknown|Not verified|Teaching|Students|Public or/);
});
