/**
 * Choosing programs on the full quiz's results, and what the comparison page shows for them
 * (docs/contracts.md, "Comparison on the results page" and "Comparison page"). The page's own
 * controls are tested in Compare.test.tsx.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  SUBMIT, address, click, comparison, finishFullQuiz, finishQuickQuiz, openQuiz, openResults, option, server, statusText, stored,
  storedLocally,
  textOf, visited,
} from "@/test/quizResults";
import {
  COMPONENTS, LANGUAGES, PROGRAMS, RAW_ID, SHOWN, SNAPSHOT, TEXT, TOTAL, countFacts, fullQuizResponse,
} from "@/test/comparisonFixtures";
import { student } from "@/test/services";
import romanianTexts from "@/test/romanian.json";

const [A, B, C, D, E] = SHOWN;

describe.each(LANGUAGES)("selecting programs in %s", (language) => {
  const {
    ui, named, limitMessage, card, cardButton, compareLink, articles, article, add, expectAdded, expectSelected, openCompare, backToResults,
  } = comparison(language);

  it("starts empty, adds and removes from a card, and leads to the comparison", async () => {
    await openResults(language);
    expectAdded(SHOWN);
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0); // present before anything is announced

    add(B, A);
    expectAdded(SHOWN, A, B); // an added program has no second add button
    expect(statusText()).toContain(A.program_name);
    // The comparison, its facts and the exports are on their own page only.
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: ui.comparePrograms })).not.toBeInTheDocument();
    for (const name of [ui.pdf, ui.excel]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

    await openCompare();
    expectSelected(B, A); // the order added, not the rank
    await backToResults();

    const added = statusText();
    fireEvent.click(cardButton("remove", A));
    expectAdded(SHOWN, B);
    expect(statusText()).toContain(A.program_name);
    expect(statusText()).not.toBe(added);
    await openCompare();
    expectSelected(B);
  });

  it("explains the limit and changes nothing until the student chooses", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, C, D);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(limitMessage());
    expect(alert).toHaveFocus();
    expectAdded(SHOWN, A, B, C);
    for (const program of [A, B, C]) expect(within(alert).getByRole("button", { name: named("replace", program) })).toBeEnabled();

    fireEvent.click(within(alert).getByRole("button", { name: ui.keep }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectAdded(SHOWN, A, B, C);
    expect(document.body).not.toHaveFocus();
    await openCompare();
    expectSelected(A, B, C);
  });

  it("replaces a program in the same position", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, C, D);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: named("replace", B) }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectAdded(SHOWN, A, C, D);
    expect(document.body).not.toHaveFocus();
    await openCompare();
    expectSelected(A, D, C);
  });

  it("shows the same index and rank as the results, with their meaning", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, D);
    const scores = new Map([A, B, D].map((program) => [program, card(program).querySelector(".score-circle")!.textContent!]));
    await openCompare();

    for (const [program, score] of scores) {
      const shown = textOf(article(program));
      expect(shown).toContain(ui.score);
      expect(shown).toMatch(new RegExp(`(?<![\\d.,])${score}(?![.,]?\\d)`));
      expect(shown).toContain(`${program.rank} ${ui.of} ${TOTAL}`);
      expect(shown).toContain(program.university_name);
    }
    expect(textOf(document.body)).toContain(ui.noChance);
  });

  it("lists all nine score parts as text, with notes and parts that were not scored", async () => {
    student("application_prep");
    await openResults(language);
    add(A, B, C);
    await openCompare();

    for (const program of [A, B, C]) {
      const items = within(article(program)).getAllByRole("list")
        .map((list) => within(list).getAllByRole("listitem")).find((found) => found.length === COMPONENTS.length)!;
      expect(items).toBeDefined();
      program.components.forEach(({ status, points, max_points, note }, index) => {
        const text = textOf(items[index]);
        const [whole, tenths] = points.toFixed(1).split(".");
        const amount = new RegExp(`(?<![\\d.,])${whole}${language === "en" ? "\\." : "[.,]"}${tenths} ?/ ?${max_points}(?!\\d)`);
        expect(text).toContain(COMPONENTS[index][language]);
        if (status === "not_scored") {
          expect(text).toContain(TEXT[language].notScored);
          expect(text).not.toMatch(amount);
        } else {
          expect(text).toMatch(amount);
          expect(items[index].querySelector('[aria-hidden="true"]')).not.toBeNull(); // the bar
        }
        // Only a part with a note has further text.
        const rest = text.replace(COMPONENTS[index][language], "").replace(amount, "").replace(TEXT[language].notScored, "");
        if (note) expect(rest).toMatch(/\p{L}{3}/u);
        else if (status === "scored") expect(rest).not.toMatch(/\p{L}{3}/u);
      });
      expect(textOf(article(program))).not.toMatch(RAW_ID);
    }
  });

  it("marks unverified and unknown facts, never as zero or free, and links to a known website", async () => {
    student("application_prep");
    await openResults(language);
    // The cards: tuition is always unknown, and duration and language may be.
    for (const program of SHOWN) {
      const { duration_years, teaching_language } = program.facts;
      const missing = 1 + [duration_years, teaching_language].filter(({ value }) => value === null).length;
      expect(textOf(card(program)).split(TEXT[language].unknown).length - 1).toBe(missing);
      expect(textOf(card(program))).not.toMatch(/€|\bnull\b|NaN/);
    }
    add(A, B, C); // C has no known fact, B no website
    await openCompare();

    for (const program of [A, B, C]) {
      const shown = article(program);
      expect(within(shown).getAllByText(TEXT[language].unknown).length).toBeGreaterThanOrEqual(countFacts(program, "unknown"));
      expect(within(shown).queryAllByText(TEXT[language].notVerified).length).toBeGreaterThanOrEqual(countFacts(program, "not_verified"));
      expect(textOf(shown)).not.toMatch(/€ ?0|0 ?€|\bfree\b|gratuit|\bnull\b|undefined|NaN/i);
      if (program.facts.city.value) expect(textOf(shown)).toContain(String(program.facts.city.value));
      const website = within(shown).queryAllByRole("link").filter((link) => link.getAttribute("href") === program.official_url);
      expect(website).toHaveLength(program.official_url ? 1 : 0);
    }
    expect(within(article(C)).queryByText(TEXT[language].notVerified)).not.toBeInTheDocument();
  });

  it("starts over from the full quiz's results without touching sign-in or language", async () => {
    const copy = await openResults(language);
    add(A, B);
    const kept = { access_token: "synthetic-access", refresh_token: "synthetic-refresh", "unihub.language": language };
    const cleared = ["quizStarted", "quizProgress"];
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
    for (const key of cleared) localStorage.setItem(key, "synthetic");

    click(ui.reset);

    expect(await screen.findByText("Synthetic quick?")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: new RegExp(ui.comparePrograms) })).not.toBeInTheDocument();
    for (const key of cleared) expect(localStorage.getItem(key)).toBeNull();
    for (const [key, value] of Object.entries(kept)) expect(localStorage.getItem(key)).toBe(value);
    // Both quizzes are empty again (checked by the helpers), and so is the comparison.
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    expectAdded(SHOWN);
    await openCompare();
    expectSelected();
  });

  it("has no comparison on the quick quiz's results, where starting over works too", async () => {
    const copy = await openQuiz(language);
    await finishQuickQuiz(copy);
    expect(screen.queryByRole("link", { name: new RegExp(ui.comparePrograms) })).not.toBeInTheDocument();
    for (const key of ["quizStarted", "quizProgress"]) localStorage.setItem(key, "synthetic");
    localStorage.setItem("access_token", "synthetic-access");

    click(ui.reset);

    expect(await screen.findByText("Synthetic quick?")).toBeInTheDocument();
    expect(option()).not.toHaveClass("selected");
    expect(screen.getByRole("button", { name: copy.submit })).toBeDisabled();
    expect(Object.keys(localStorage).sort()).toEqual(["access_token", "unihub.language"]);
  });

  it("keeps the answers when editing, refreshes the selection and announces what was removed", async () => {
    const copy = await openResults(language);
    add(A, B);
    // New results: A drops to second place with a lower index, B is no longer included.
    const changed = { ...A, rank: 2, match_score: 70, components: A.components.map((part) => ({ ...part, points: part.max_points * 0.7 })) };
    const now = [{ ...D, rank: 1 }, changed, { ...E, rank: 3 }];
    server.replies[SUBMIT] = fullQuizResponse(now, 18, "second.snapshot.token");

    click(ui.edit);
    expect(await screen.findByText("Synthetic full?")).toBeInTheDocument();
    expect(option()).toHaveClass("selected");
    fireEvent.click(option("SECOND"));
    click(copy.submit);
    await screen.findByRole("heading", { name: copy.programResultsTitle });

    const answers = server.requests(SUBMIT).map(({ data }) => JSON.parse(data).answers);
    expect(answers).toEqual([
      [{ question_id: "full", answer: "first_option" }],
      [{ question_id: "full", answer: "second_option" }],
    ]);
    expectAdded(now, changed);
    await waitFor(() => expect(statusText()).toMatch({ en: /remove|no longer/i, ro: /elimin|scos|nu mai/i }[language]));
    await openCompare();
    expectSelected(changed);
    expect(textOf(article(changed))).toContain(`2 ${ui.of} 18`);
    expect(textOf(article(changed))).toMatch(/(?<![\d.,])70(?![.,]?\d)/);
  });
});

const { ui, card, cardButton, article, add, expectAdded, expectSelected, openCompare, backToResults } = comparison();

it("describes in words how close a program is to the best match", async () => {
  student("application_prep");
  await openResults();
  add(A, B, C);
  await openCompare();
  expect(textOf(article(A))).toContain("The best match");
  expect(textOf(article(B))).toContain("Less than 1 point below the best match"); // 0.4
  expect(textOf(article(C))).toContain("About 5 points below the best match"); // 5.1

  await backToResults();
  fireEvent.click(cardButton("remove", A));
  add(D);
  await openCompare();
  expect(textOf(article(D))).toContain("About 8 points below the best match"); // 7.8, also without the best one selected
});

it.each([
  { language: "en", one: "About 1 point below the best match", under: "Less than 1 point below the best match", best: "The best match" },
  { language: "ro", one: romanianTexts.closeness.one, under: romanianTexts.closeness.under, best: romanianTexts.closeness.best },
] as const)("uses the singular for 1 point and never calls a tied lower rank the best match in $language", async ({ language, one, under, best }) => {
  const { article, add, openCompare } = comparison(language);
  const tied = { ...B, match_score: A.match_score };
  const close = { ...C, match_score: A.match_score - 1.4 };
  server.replies[SUBMIT] = fullQuizResponse([A, tied, close, D, E]);
  student("application_prep");
  await openResults(language);
  add(A, tied, close);
  await openCompare();

  expect(textOf(article(A))).toContain(best);
  expect(textOf(article(A))).not.toContain(under);
  expect(textOf(article(tied))).toContain(under);
  expect(textOf(article(close))).toContain(one);
});

it("adds a program again after it was removed, still only once", async () => {
  await openResults();
  add(A);
  fireEvent.click(cardButton("remove", A));
  add(A);
  expectAdded(SHOWN, A);
  await openCompare();
  expectSelected(A);
});

it("shows a name with markup as plain text", async () => {
  await openResults();
  add(C);
  await openCompare();
  expect(article(C).querySelector("b")).toBeNull();
  expect(textOf(article(C))).toContain(C.program_name);
});

it("keeps the selection when the language changes", async () => {
  await openResults();
  add(A, C);
  await openCompare();
  const { setLanguage } = await import("@/i18n");
  await act(async () => setLanguage("ro"));

  const romanian = comparison("ro");
  romanian.expectSelected(A, C);
  expect(textOf(document.body)).toContain(romanian.ui.noChance);
  expect(textOf(document.body)).not.toMatch(/Unknown|Not verified|Not scored|admission/);
});

it("shows the existing notice when the quiz session expired while editing", async () => {
  const copy = await openResults();
  add(A);
  server.failures[SUBMIT] = { status: 403, detail: "This quiz session is invalid or has expired" };
  click(ui.edit);
  await screen.findByText("Synthetic full?");
  click(copy.submit);

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(copy.sessionExpired.message);
  expect(option()).toHaveClass("selected");

  // Restarting from the notice clears the comparison as well.
  server.failures = {};
  fireEvent.click(within(alert).getByRole("button"));
  await screen.findByText("Synthetic quick?");
  await finishQuickQuiz(copy);
  await finishFullQuiz(copy);
  expectAdded(SHOWN);
});

it("writes nothing about the selection to storage, and nothing about the comparison to localStorage, cookies or URLs", async () => {
  student("application_prep");
  await openResults();
  const [writes, requests, addresses] = [stored.length, server.sent.length, visited.length];
  add(A, B, C, D);
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: ui.keep }));
  fireEvent.click(cardButton("remove", B));

  expect(stored.slice(writes)).toEqual([]);
  expect(storedLocally.join()).not.toContain(SNAPSHOT);
  expect(document.cookie).toBe("");
  expect(server.sent.slice(requests)).toEqual([]);
  expect(visited.slice(addresses)).toEqual([]);
  expect(address()).toBe("/quiz");
  expect(card(A)).toBeInTheDocument();
});
