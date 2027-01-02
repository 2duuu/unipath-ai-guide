/**
 * Choosing what to compare on version 2's results (docs/decisions/0019-quiz-v2-comparison.md, "Pages"):
 * universities after the quick quiz and programs after the full one, with a score or without.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language, type University } from "@/test/comparisonFixtures";
import {
  PROGRAMS_V2, SNAPSHOT_V2, TEXT_V2, UNIVERSITIES_V2, fullResponseV2, type ProgramV2,
} from "@/test/comparisonV2";
import {
  TAB_KEY, UNIVERSITIES_URL, address, click, comparedAtOnce, comparison, finishQuickQuiz, openSite, server, statusText, stored, storedLocally, visit,
  visited, type Copy,
} from "@/test/quizResults";
import { student } from "@/test/services";
import {
  KINDS, card, findQuestion, findResults, forward, openResultsV2, replyWith, response, startFull, type V2Result,
} from "@/test/quizV2";

const [A, B, , , U1, U2] = PROGRAMS_V2;
type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
const named = (item: unknown) => item as Named;

/** The buttons on a result, for what it is called in them. */
function controls(language: Language, item: unknown, result: V2Result) {
  const { named: nameOf } = comparison(language);
  const button = (action: "add" | "remove") => within(card(result)).queryByRole("button", { name: nameOf(action, named(item)) });
  return {
    press: (action: "add" | "remove") => {
      const found = button(action);
      expect(found, `"${nameOf(action, named(item))}"`).not.toBeNull();
      fireEvent.click(found!);
    },
    expectAdded: (isAdded: boolean) => {
      expect(button(isAdded ? "remove" : "add"), nameOf(isAdded ? "remove" : "add", named(item))).not.toBeNull();
      expect(button(isAdded ? "add" : "remove")).toBeNull();
    },
  };
}

describe.each(LANGUAGES)("the quick quiz's results in %s", (language) => {
  const { ui, named: nameOf, limitMessage, expectSelected } = comparison(language);
  const reply = response("quick");
  // A fourth university passes the limit.
  reply.unranked.push({ ...reply.unranked[0], university_id: 45, university_name: "Example Romanian University" } as unknown as V2Result);
  const results = [...reply.matches, ...reply.unranked];
  const items = results.map((each) => {
    const { university_id: id, university_name: name } = each as unknown as { university_id: number; university_name: string };
    return { ...structuredClone(UNIVERSITIES_V2[0]), id, name, name_en: name } as University;
  });
  const on = (index: number) => controls(language, items[index], results[index]);
  const link = (count: number) => screen.queryByRole("link", { name: `${ui.compareUniversities} (${count} ${ui.of} ${comparedAtOnce()})` });

  it("add ranked and unranked universities, which the universities tab then compares", async () => {
    server.replies[UNIVERSITIES_URL] = { universities: items, total: items.length };
    await openResultsV2("quick", reply, language);
    results.forEach((_, index) => on(index).expectAdded(false));
    expect(link(0)).toHaveAttribute("href", "/compare?tab=universities");
    // Below the results.
    expect(card(results[3]).compareDocumentPosition(link(0)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The score belongs to one of its programs, so there is nothing to compare programs with.
    expect(screen.queryByRole("link", { name: new RegExp(`^${ui.comparePrograms}`) })).not.toBeInTheDocument();

    const writes = stored.length;
    on(2).press("add"); // without a score
    on(0).press("add");
    expect(statusText()).toContain(items[0].name);
    [true, false, true, false].forEach((isAdded, index) => on(index).expectAdded(isAdded));
    on(0).press("remove");
    expect(link(1)).toBeInTheDocument();
    on(0).press("add");

    fireEvent.click(link(2)!);
    await screen.findByRole("heading", { level: 1, name: ui.heading });
    expect(address()).toBe("/compare?tab=universities");
    await waitFor(() => expectSelected(items[2], items[0]));
    expect(stored.slice(writes)).toEqual([]);
  });

  it("explain the limit of three universities and let the student with a package replace one", async () => {
    student("application_prep");
    await openResultsV2("quick", reply, language);
    for (const index of [0, 1, 2, 3]) on(index).press("add");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(limitMessage("universities"));
    expect(alert).toHaveFocus();
    [true, true, true, false].forEach((isAdded, index) => on(index).expectAdded(isAdded));
    fireEvent.click(within(alert).getByRole("button", { name: nameOf("replace", items[1]) }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    [true, false, true, true].forEach((isAdded, index) => on(index).expectAdded(isAdded));
    expect(link(3)).toBeInTheDocument();
  });
});

describe.each(LANGUAGES)("the full quiz's results in %s", (language) => {
  const { limitMessage, compareLink, openCompare, expectSelected, backToResults, named: nameOf } = comparison(language);
  const reply = fullResponseV2();
  const results = [...reply.matches, ...reply.unranked];
  const on = (program: ProgramV2) => controls(language, program, results.find(({ program_id }) => program_id === program.program_id)!);

  it("add ranked and unranked programs and lead to their comparison", async () => {
    await openResultsV2("full", reply, language);
    expect(compareLink(0)).toHaveAttribute("href", "/compare");
    for (const program of PROGRAMS_V2) on(program).expectAdded(false);
    on(U1).press("add");
    on(B).press("add");
    expect(statusText()).toContain(B.program_name);
    expect(compareLink(2)).toBeInTheDocument();
    for (const program of PROGRAMS_V2) on(program).expectAdded(program === U1 || program === B);

    await openCompare();
    expectSelected(named(U1), named(B)); // the order added
    await backToResults();
    on(U1).press("remove");
    expect(compareLink(1)).toBeInTheDocument();
  });

  it("explain the limit of three programs and let the student with a package replace one", async () => {
    student("application_prep");
    await openResultsV2("full", reply, language);
    for (const program of [A, U1, B, U2]) on(program).press("add");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(limitMessage());
    on(U2).expectAdded(false);
    fireEvent.click(within(alert).getByRole("button", { name: nameOf("replace", named(U1)) }));
    for (const program of PROGRAMS_V2) on(program).expectAdded([A, U2, B].includes(program));
    await openCompare();
    expectSelected(named(A), named(U2), named(B));
  });
});

const results = fullResponseV2();
const onEnglish = (program: ProgramV2) =>
  controls("en", program, [...results.matches, ...results.unranked].find(({ program_id }) => program_id === program.program_id)!);

it("keeps the programs that are still in the results after editing the answers", async () => {
  const { compareLink, openCompare, expectSelected } = comparison();
  const copy: Copy = await openResultsV2("full", results);
  for (const program of [A, U1]) onEnglish(program).press("add");

  // Now the first one has no score any more, and the other one is gone.
  const changed = fullResponseV2();
  const [first] = changed.matches.splice(0, 1);
  changed.unranked = [{ ...first, rank: null, match_score: null } as unknown as V2Result];
  changed.matches.forEach((each, index) => { each.rank = index + 1; });
  replyWith("full", changed);
  click(copy.comparison.editAnswers);
  await findQuestion("class_size");
  fireEvent.click(forward(copy));
  await findResults(copy, "full");

  expect(compareLink(1)).toBeInTheDocument();
  await waitFor(() => expect(statusText()).toContain(U1.program_name));
  await openCompare();
  expectSelected(named(A));
  expect(comparison().article(named(A))).toHaveTextContent(TEXT_V2.en.notRanked);
});

it("forgets the programs and the kept comparison when starting over", async () => {
  const copy = await openResultsV2("full", results);
  onEnglish(A).press("add");
  expect(sessionStorage.getItem(TAB_KEY)).not.toBeNull();
  click(copy.comparison.startOver);
  await findQuestion("degree");
  expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  await act(async () => {});
  fireEvent.click(forward(copy));
  await findResults(copy, "quick");
  await waitFor(() => expect(sessionStorage).toHaveLength(0));
});

describe("starting over and the chosen universities", () => {
  const { named: nameOf, expectSelected } = comparison();
  const offerUniversities = (universities: University[]) => {
    server.replies[UNIVERSITIES_URL] = { universities, total: universities.length };
  };
  const openUniversities = async (...chosen: University[]) => {
    await visit("/compare?tab=universities");
    await waitFor(() => expectSelected(...chosen));
  };

  it.each(KINDS)("clears them on version 2's results of the %s quiz", async (kind) => {
    offerUniversities(UNIVERSITIES_V2);
    const [technical, engineering] = UNIVERSITIES_V2; // both are in the quick quiz's results
    const copy = await openResultsV2("quick");
    for (const university of [technical, engineering]) click(nameOf("add", university));
    if (kind === "full") {
      replyWith("full", results);
      await startFull(copy, ["class_size"]);
      fireEvent.click(forward(copy));
      await findResults(copy, "full");
    }
    await openUniversities(technical, engineering);
    await visit("/quiz");
    await findResults(copy, kind);

    click(copy.comparison.startOver);
    await findQuestion("degree");
    await openUniversities();
  });

  // Regression guard: version 1's results do not offer universities.
  it("keeps them on version 1's results", async () => {
    offerUniversities(UNIVERSITIES_V2);
    const [technical] = UNIVERSITIES_V2;
    const copy = await openSite("/universities");
    fireEvent.click(await screen.findByRole("button", { name: nameOf("add", technical) }));
    await visit("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    click(copy.comparison.startOver);
    await screen.findByText("Synthetic quick?");
    await openUniversities(technical);
  });
});

it("keeps the comparison only in this tab, without answers, and out of addresses", async () => {
  await openResultsV2("full", results);
  onEnglish(A).press("add");
  expect(sessionStorage.getItem(TAB_KEY)).toContain(SNAPSHOT_V2);
  expect(sessionStorage.getItem(TAB_KEY)).not.toMatch(/synthetic\.profile\.token|"answers"|profile_id/);
  expect([...storedLocally, ...visited, address()].join()).not.toMatch(new RegExp(`${SNAPSHOT_V2}|${A.program_name}`));
});

// Regression guard: the quick quiz returns no comparison.
it("keeps nothing to compare programs with after the quick quiz alone", async () => {
  await openResultsV2("quick");
  expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
});
