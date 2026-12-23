/**
 * Comparing programs on the full quiz's results (docs/decisions/0013-program-comparison.md;
 * texts and roles: docs/contracts.md, "Comparison on the results page").
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  SUBMIT, click, comparison, finishFullQuiz, finishQuickQuiz, openQuiz, openResults, option, server, statusText, stored, textOf,
} from "@/test/quizResults";
import {
  COMPONENTS, LANGUAGES, PROGRAMS, RAW_ID, SHOWN, SNAPSHOT, TEXT, TOTAL, countFacts, fullQuizResponse,
} from "@/test/comparisonFixtures";
import romanianTexts from "@/test/romanian.json";

const [A, B, C, D, E] = SHOWN;

describe.each(LANGUAGES)("selecting programs in %s", (language) => {
  const { ui, named, section, card, cardButton, articles, article, add, expectSelected } = comparison(language);

  it("starts empty, adds from a card, and removes from the card or the section", async () => {
    await openResults(language);
    expect(within(section()).getByRole("heading", { name: ui.section })).toBeInTheDocument();
    expect(within(section()).getByText(ui.empty)).toBeInTheDocument();
    expectSelected();
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0); // present before anything is announced

    add(B, A);
    expectSelected(B, A); // the order added, not the rank
    expect(within(section()).queryByText(ui.empty)).not.toBeInTheDocument();
    expect(statusText()).toContain(A.program_name);

    // An added program has no second add button, on its card or elsewhere.
    expect(screen.queryByRole("button", { name: named("add", A) })).not.toBeInTheDocument();
    const added = statusText();
    fireEvent.click(cardButton("remove", A));
    expectSelected(B);
    expect(statusText()).toContain(A.program_name);
    expect(statusText()).not.toBe(added);

    fireEvent.click(within(article(B)).getByRole("button", { name: named("remove", B) }));
    expectSelected();
    expect(statusText()).toContain(B.program_name);
    expect(within(section()).getByText(ui.empty)).toBeInTheDocument();
    expect(within(section()).getByRole("heading", { name: ui.section })).toHaveFocus();
    add(B);
    expectSelected(B);
  });

  it("explains the limit and changes nothing until the student chooses", async () => {
    await openResults(language);
    add(A, B, C, D);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(ui.limit);
    expect(alert).toHaveFocus();
    expectSelected(A, B, C);
    for (const program of [A, B, C]) expect(within(alert).getByRole("button", { name: named("replace", program) })).toBeEnabled();

    fireEvent.click(within(alert).getByRole("button", { name: ui.keep }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectSelected(A, B, C);
    expect(cardButton("add", D)).toBeEnabled();
    expect(document.body).not.toHaveFocus();
  });

  it("replaces a program in the same position", async () => {
    await openResults(language);
    add(A, B, C, D);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: named("replace", B) }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectSelected(A, D, C);
    expect(cardButton("remove", D)).toBeEnabled();
    expect(cardButton("add", B)).toBeEnabled();
    expect(document.body).not.toHaveFocus();
  });

  it("shows the same index and rank as the results, with their meaning", async () => {
    await openResults(language);
    add(A, B, D);

    for (const program of [A, B, D]) {
      const shown = textOf(article(program));
      const score = card(program).querySelector(".score-circle")!.textContent!;
      expect(shown).toContain(ui.score);
      expect(shown).toMatch(new RegExp(`(?<![\\d.,])${score}(?![.,]?\\d)`));
      expect(shown).toContain(`${program.rank} ${ui.of} ${TOTAL}`);
      expect(shown).toContain(program.university_name);
    }
    expect(textOf(section())).toContain(ui.noChance);
  });

  it("lists all nine score parts as text, with notes and parts that were not scored", async () => {
    await openResults(language);
    add(A, B, C);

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
    await openResults(language);
    add(A, B, C); // C has no known fact, B no website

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
    // The result cards: tuition is always unknown, and duration and language may be.
    for (const program of SHOWN) {
      const { duration_years, teaching_language } = program.facts;
      const missing = 1 + [duration_years, teaching_language].filter(({ value }) => value === null).length;
      expect(textOf(card(program)).split(TEXT[language].unknown).length - 1).toBe(missing);
      expect(textOf(card(program))).not.toMatch(/€|\bnull\b|NaN/);
    }
  });

  it("starts over from the full quiz's results without touching sign-in or language", async () => {
    const copy = await openResults(language);
    add(A, B);
    const kept = { access_token: "synthetic-access", refresh_token: "synthetic-refresh", "unihub.language": language };
    const cleared = ["pendingQuizSave", "quizStarted", "quizProgress"];
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
    for (const key of cleared) localStorage.setItem(key, "synthetic");

    click(ui.reset);

    expect(await screen.findByText("Synthetic quick?")).toBeInTheDocument();
    expect(articles).toThrow(); // the section is gone
    for (const key of cleared) expect(localStorage.getItem(key)).toBeNull();
    for (const [key, value] of Object.entries(kept)) expect(localStorage.getItem(key)).toBe(value);
    // Both quizzes are empty again (checked by the helpers), and so is the comparison.
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    expect(within(section()).getByText(ui.empty)).toBeInTheDocument();
  });

  it("has no comparison on the quick quiz's results, where starting over works too", async () => {
    const copy = await openQuiz(language);
    await finishQuickQuiz(copy);
    expect(screen.queryByRole("region", { name: ui.section })).not.toBeInTheDocument();
    for (const key of ["pendingQuizSave", "quizStarted", "quizProgress"]) localStorage.setItem(key, "synthetic");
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
    const first = { ...D, rank: 1 };
    server.replies[SUBMIT] = fullQuizResponse([first, changed, { ...E, rank: 3 }], 18, "second.snapshot.token");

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
    expectSelected(changed);
    expect(textOf(article(changed))).toContain(`2 ${ui.of} 18`);
    expect(textOf(article(changed))).toMatch(/(?<![\d.,])70(?![.,]?\d)/);
    await waitFor(() => expect(statusText()).toMatch({ en: /remove|no longer/i, ro: /elimin|scos|nu mai/i }[language]));
  });
});

const { ui, card, cardButton, section, article, add, expectSelected } = comparison();

it("describes in words how close a program is to the best match", async () => {
  await openResults();
  add(A, B, C);
  expect(textOf(article(A))).toContain("The best match");
  expect(textOf(article(B))).toContain("Less than 1 point below the best match"); // 0.4
  expect(textOf(article(C))).toContain("About 5 points below the best match"); // 5.1

  fireEvent.click(cardButton("remove", A));
  add(D);
  expect(textOf(article(D))).toContain("About 8 points below the best match"); // 7.8, also without the best one selected
});

it.each([
  { language: "en", one: "About 1 point below the best match", under: "Less than 1 point below the best match", best: "The best match" },
  { language: "ro", one: romanianTexts.closeness.one, under: romanianTexts.closeness.under, best: romanianTexts.closeness.best },
] as const)("uses the singular for 1 point and never calls a tied lower rank the best match in $language", async ({ language, one, under, best }) => {
  const { article, add } = comparison(language);
  const tied = { ...B, match_score: A.match_score };
  const close = { ...C, match_score: A.match_score - 1.4 };
  server.replies[SUBMIT] = fullQuizResponse([A, tied, close, D, E]);
  await openResults(language);
  add(A, tied, close);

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
  expectSelected(A);
});

it("shows a name with markup as plain text", async () => {
  await openResults();
  add(C);
  expect(section().querySelector("b")).toBeNull();
  expect(textOf(article(C))).toContain(C.program_name);
});

it("keeps the selection when the language changes", async () => {
  await openResults();
  add(A, C);
  const { setLanguage } = await import("@/i18n");
  await act(async () => setLanguage("ro"));

  const romanian = comparison("ro");
  romanian.expectSelected(A, C);
  expect(textOf(romanian.section())).toContain(romanian.ui.noChance);
  expect(textOf(romanian.section())).not.toMatch(/Unknown|Not verified|Not scored|admission/);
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
  expect(within(section()).getByText(ui.empty)).toBeInTheDocument();
});

it("writes nothing about the comparison to storage, cookies or URLs", async () => {
  await openResults();
  const [writes, requests] = [stored.length, server.sent.length];
  add(A, B, C, D);
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: ui.keep }));
  fireEvent.click(cardButton("remove", B));

  expect(stored.slice(writes)).toEqual([]);
  expect(stored.join()).not.toContain(SNAPSHOT);
  expect(document.cookie).toBe("");
  expect(server.sent.slice(requests)).toEqual([]);
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/quiz$/);
  expect(window.location.href).not.toMatch(/snapshot|31/);
  expect(card(A)).toBeInTheDocument();
});
