/**
 * The comparison page with version 2's results (docs/decisions/0019-quiz-v2-comparison.md, "Pages").
 * Everything is real except HTTP and the file builders. The quiz's results are opened first and give the data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, SHOWN, exportOf, fullQuizResponse, type Language } from "@/test/comparisonFixtures";
import {
  FACTS_V2, LISTS, MIDDLE_VALUE, PROGRAMS_V2, RAW_CODE, SNAPSHOT_V2, TEXT_V2, UNIVERSITIES_V2, ZERO, comparisonOf, exportV2,
  fullResponseV2, goodToKnow, listsOf, pointsPattern, unansweredV2, valuePattern, type ProgramV2,
} from "@/test/comparisonV2";
import {
  EXPORT, FRESH_SNAPSHOT, LATEST, SAVED_AT, SUBMIT, UI, UNIVERSITIES_URL, click, comparison, openResults, reload, server, textOf, type Copy,
} from "@/test/quizResults";
import { openResultsV2, question, type V2Response } from "@/test/quizV2";
import { student } from "@/test/services";
import { PARTS, v2Copy } from "@/test/quizV2Copy";

const builders = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const [A, B, C, D, U1, U2] = PROGRAMS_V2;
type Item = Parameters<ReturnType<typeof comparison>["named"]>[1];
const as = (item: ProgramV2) => item as unknown as Item;
const ALL = PROGRAMS_V2.map(as);

/** With a package, because many of these compare three programs. */
beforeEach(() => {
  student("application_prep");
  server.replies[UNIVERSITIES_URL] = { universities: UNIVERSITIES_V2, total: UNIVERSITIES_V2.length };
});
afterEach(() => vi.restoreAllMocks());

/** The page as a student uses it, in one language. */
function compare(language: Language) {
  const page = comparison(language);
  const { ui, slotButton, dialog, choices, choose, panel } = page;
  const pick = async (position: number, button: string, item: Item) => {
    await waitFor(() => slotButton(position, button));
    fireEvent.click(slotButton(position, button));
    await screen.findByRole("dialog");
    await waitFor(() => choose(item));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  };
  return {
    ...page,
    pick,
    /** Takes the quiz and opens the page as another address in the same tab, so it does not depend on the results page. */
    open: async (reply: V2Response = fullResponseV2(), path = "/compare"): Promise<Copy> => {
      await openResultsV2("full", reply, language);
      return reload(path, language);
    },
    fill: async (...programs: ProgramV2[]) => {
      for (const [position, program] of programs.entries()) await pick(position, ui.addProgram, as(program));
      page.expectSelected(...programs.map(as));
    },
    offered: async () => {
      fireEvent.click(slotButton(0, ui.addProgram));
      await screen.findByRole("dialog");
      const found = choices(ALL).map(({ item }) => item);
      fireEvent.keyDown(dialog(), { key: "Escape", code: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      return found;
    },
    text: (program: ProgramV2) => textOf(page.article(as(program))),
    panelText: () => textOf(panel()),
  };
}

/** What follows a heading of an article, up to its next heading, or null without that heading. */
function under(article: HTMLElement, title: string) {
  const headings = within(article).getAllByRole("heading");
  const start = headings.find((heading) => textOf(heading) === title);
  if (!start) return null;
  const end = headings[headings.indexOf(start) + 1];
  const isInside = (node: Node) =>
    !!(start.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    && !(start.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_CONTAINED_BY)
    && (!end || !!(end.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING));
  const texts: string[] = [];
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (isInside(walker.currentNode)) texts.push(walker.currentNode.textContent!);
  return { text: texts.join(" ").replace(/\s+/g, " ").trim(), items: within(article).queryAllByRole("listitem").filter(isInside).map(textOf) };
}
/** The list with one item for each of these parts. */
function breakdown(article: HTMLElement, names: string[]) {
  const lists = within(article).getAllByRole("list").map((list) => within(list).queryAllByRole("listitem"));
  const found = lists.find((items) => items.length === names.length && items.every((item, index) => textOf(item).includes(names[index])));
  expect(found, `a list of ${names.join(", ")}`).toBeDefined();
  return found!;
}
/** The facts of a program: the description list with 19 entries. */
function facts(article: HTMLElement) {
  const list = [...article.querySelectorAll("dl")].find((each) => each.querySelectorAll("dt").length === FACTS_V2.length);
  expect(list, "a list of 19 facts").toBeDefined();
  const labels = [...list!.querySelectorAll("dt")].map(textOf);
  const values = [...list!.querySelectorAll<HTMLElement>("dd")];
  expect(values).toHaveLength(FACTS_V2.length);
  return { labels, values };
}

describe.each(LANGUAGES)("version 2's programs on the comparison page in %s", (language) => {
  const texts = TEXT_V2[language];
  const { ui, open, fill, offered, article, text, panel, panelText, tab, slots } = compare(language);
  const index = (value: string | number) => new RegExp(`${ui.score}:? ${value}(?![\\d.,]*\\d)`);

  it("shows index, place, coverage and closeness of ranked programs", async () => {
    const copy = await open();
    await fill(A, B, D);
    for (const program of [A, B, D]) {
      expect(text(program)).toMatch(index(Math.round(program.match_score!)));
      expect(text(program)).toContain(`${program.rank} ${ui.of} 14`);
      const { known, answered } = program.coverage;
      expect(text(program)).toContain(v2Copy(copy).coverage(known, answered));
      for (const missing of [texts.noScore, texts.notRanked, texts.tooLittle]) expect(text(program)).not.toContain(missing);
    }
    expect(text(A)).toContain(texts.best);
    expect(text(B)).toContain(texts.about3Below); // 2.8
    expect(panelText()).toContain(texts.indexMeaning);
    expect(panelText()).toContain(ui.noChance);
    expect(panelText()).toContain(texts.tuitionNote);
  });

  it("shows programs without a score as such, never as 0 or as the best match", async () => {
    const copy = await open();
    await fill(U1, U2);
    for (const program of [U1, U2]) {
      expect(text(program)).toMatch(index(texts.noScore));
      expect(text(program)).toContain(texts.notRanked);
      expect(text(program)).toContain(texts.tooLittle);
      expect(text(program)).toContain(v2Copy(copy).coverage(program.coverage.known, program.coverage.answered));
      expect(text(program)).not.toContain(texts.best);
      expect(text(program)).not.toMatch(new RegExp(`\\d ${ui.of} 14\\b`));
      expect(text(program)).not.toMatch(ZERO); // neither has a part or a fact of 0
      expect(text(program)).not.toMatch(RAW_CODE);
    }
  });

  it("lists every part asked for a program in the results, with its points, \"unknown\" or \"not asked\"", async () => {
    const copy = await open();
    const names = PARTS.map((id) => v2Copy(copy).parts[id]);
    await fill(B, D, U1);
    const seen = new Set<string>();
    for (const program of [B, D, U1]) {
      const items = breakdown(article(as(program)), names);
      program.components.forEach((part, position) => {
        const shown = textOf(items[position]);
        seen.add(part.status);
        if (part.status === "scored") return expect(shown).toMatch(pointsPattern(part, language));
        expect(shown).toContain(part.status === "unknown" ? texts.unknown : texts.notAsked);
        expect(shown).not.toContain(part.status === "unknown" ? texts.notAsked : texts.unknown);
        expect(shown, "no points").not.toMatch(/\d\s*\//);
        expect(shown).not.toMatch(ZERO);
        // A bar, if there is one, is empty.
        for (const bar of items[position].querySelectorAll<HTMLElement>("[aria-hidden=true] [style*=width]")) {
          expect(parseFloat(bar.style.width) || 0).toBe(0);
        }
      });
    }
    expect([...seen].sort()).toEqual(["not_asked", "scored", "unknown"]);
    expect(panelText()).not.toMatch(MIDDLE_VALUE);
  });

  it("leaves out a part that was asked for no program", async () => {
    const reply = fullResponseV2();
    for (const result of [...reply.matches, ...reply.unranked]) {
      const part = result.components.find(({ id }) => id === "career_goal")!;
      if (part.status === "scored") result.coverage.known -= 1;
      result.coverage.answered -= 1;
      Object.assign(part, { status: "not_asked", points: null });
    }
    const copy = await open(reply);
    await fill(A);
    const { parts } = v2Copy(copy);
    breakdown(article(as(A)), PARTS.filter((id) => id !== "career_goal").map((id) => parts[id]));
    expect(text(A)).not.toContain(parts.career_goal);
  });

  it("says what matches, what does not and what is unknown, by the rule of the results page", async () => {
    expect(listsOf(D)).toEqual({ // the rule itself, once in full
      matches: ["cost", "activities", "country"], mismatches: ["career_goal", "support", "theory_practice"],
      unknowns: ["subjects", "work_preferences", "city"],
    });
    const copy = await open();
    for (const programs of [[A, B, C], [D, U1, U2]]) {
      await reload("/compare", language);
      await fill(...programs);
      for (const program of programs) {
        for (const list of LISTS) {
          const found = under(article(as(program)), texts[list]);
          expect(found, `${program.program_name}: "${texts[list]}"`).not.toBeNull();
          const expected = listsOf(program)[list].map((id) => v2Copy(copy).parts[id]);
          expect(found!.items, texts[list]).toEqual(expected);
          if (!expected.length) expect(found!.text).toBe(texts.none);
        }
        for (const old of texts.oldTitles) expect(text(program)).not.toContain(old);
      }
    }
  });

  it("lists the grades sentence and the notices under \"Good to know\", if there are any", async () => {
    const copy = await open();
    await fill(A, D, U2);
    for (const program of [A, U2]) {
      const found = under(article(as(program)), texts.goodToKnow);
      expect(found, texts.goodToKnow).not.toBeNull();
      const expected = goodToKnow(program, v2Copy(copy));
      expect(expected.length).toBeGreaterThan(1);
      for (const sentence of expected) expect(found!.text).toContain(sentence);
    }
    expect(under(article(as(D)), texts.goodToKnow)).toBeNull();
  });

  it("shows all 19 facts in order, each with its value and status", async () => {
    await open();
    for (const programs of [[A, B, C], [D, U1, U2]]) {
      await reload("/compare", language);
      await fill(...programs);
      for (const program of programs) {
        const { labels, values } = facts(article(as(program)));
        expect(new Set(labels).size).toBe(FACTS_V2.length);
        FACTS_V2.forEach((key, position) => {
          const where = `${program.program_name}, ${key}`;
          expect(labels[position], where).toMatch(/\p{L}{3}/u);
          expect(labels[position], where).not.toMatch(RAW_CODE);
          const known: Record<string, string> = texts.factNames;
          if (known[key]) expect(labels[position]).toBe(known[key]);

          const { value, status } = program.facts[key];
          const shown = textOf(values[position]);
          if (status === "unknown") return expect(shown, where).toBe(texts.unknown);
          const label = { verified: texts.verified, our_reading: texts.ourReading, not_verified: texts.notVerified, sample: texts.invented }[status];
          expect(shown, where).toContain(label);
          expect(shown.slice(0, shown.indexOf(label)).trim(), where).toMatch(valuePattern(key, value, language)); // 0 and "No" are values
        });
        expect(text(program)).not.toMatch(/€|\bfree\b|gratuit/i);
        expect(text(program)).not.toMatch(RAW_CODE);
      }
    }
  });

  it("names the academic year of a verified fact and links to its source", async () => {
    await open();
    await fill(D, A);
    const { values } = facts(article(as(D)));
    FACTS_V2.forEach((key, position) => {
      const { status, source_url, academic_year } = D.facts[key];
      const links = within(values[position]).queryAllByRole("link");
      if (status !== "verified") return expect(links, key).toEqual([]);
      expect(textOf(values[position])).toContain(academic_year);
      expect(links, key).toHaveLength(1);
      expect(links[0]).toHaveAccessibleName(expect.stringContaining(texts.source));
      expect(links[0]).toHaveAttribute("href", source_url);
      expect(links[0]).toHaveAttribute("target", "_blank");
      expect(links[0].getAttribute("rel")).toContain("noopener");
    });
    expect(within(article(as(D))).getAllByRole("link").map((link) => link.getAttribute("href"))).toContain(D.official_url);
    // Another program has only its website.
    expect(within(article(as(A))).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([A.official_url]);
  });

  it("marks invented values above the slots and on each program that has them", async () => {
    const copy = await open();
    const { sampleNotice } = v2Copy(copy);
    // Before anything is chosen, because a program in the results has them.
    await waitFor(() => expect(slots()).toHaveLength(3));
    const notice = within(panel()).getByText(sampleNotice);
    expect(notice.compareDocumentPosition(slots()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await fill(A, D, U2);
    expect(text(A)).toContain(texts.sampleTag);
    expect(text(D)).not.toContain(texts.sampleTag);
    expect(text(U2)).toContain(texts.sampleTag);
  });

  it("does not speak of invented values when there are none", async () => {
    const reply = fullResponseV2();
    reply.matches = [{ ...reply.matches[3], rank: 1 }];
    reply.unranked = [reply.unranked[0]];
    reply.total = { ranked: 1, unranked: 1 };
    const copy = await open(reply);
    await fill({ ...D, rank: 1 }, U1);
    expect(text(D)).toContain(texts.best); // the page does show the data
    expect(text(U1)).toContain(texts.noScore);
    expect(panelText()).not.toContain(v2Copy(copy).sampleNotice);
    expect(panelText()).not.toContain(texts.sampleTag);
    expect(panelText()).not.toContain(texts.invented);
  });

  it("offers ranked programs by rank and then the others", async () => {
    await open();
    await waitFor(() => expect(slots()).toHaveLength(3));
    expect(await offered()).toEqual(ALL);
  });

  it("says when the student answered nothing that counts, without a 0 of 0", async () => {
    const reply = unansweredV2();
    const copy = await open(reply);
    const [program] = comparisonOf(reply).programs;
    await fill(program);
    expect(text(program)).toContain(v2Copy(copy).coverageNone);
    // What we know about the program is not the reason.
    expect(text(program)).not.toContain(texts.tooLittle);
    expect([...article(as(program)).querySelectorAll("p")].filter((each) => !textOf(each))).toEqual([]);
    expect(text(program)).toMatch(index(texts.noScore));
    expect(text(program)).toContain(texts.notRanked);
    expect(text(program)).not.toMatch(ZERO);
    for (const list of LISTS) expect(under(article(as(program)), texts[list])?.text).toBe(texts.none);
    for (const id of PARTS) expect(breakdownNames(article(as(program)))).not.toContain(v2Copy(copy).parts[id]);
  });
  const breakdownNames = (element: HTMLElement) => within(element).queryAllByRole("listitem").map(textOf);

  it("says how many programs the Excel file has, and lets the PDF have unranked ones", async () => {
    await open();
    await waitFor(() => expect(panelText()).toContain(texts.excelHint.replace("{n}", "16"))); // 14 ranked and 2 others
    const boxes = within(screen.getByRole("group", { name: ui.group })).getAllByRole("checkbox");
    expect(boxes).toHaveLength(PROGRAMS_V2.length);
    PROGRAMS_V2.forEach((program, position) =>
      expect(boxes[position]).toHaveAccessibleName(`${program.program_name}, ${program.university_name}`));
    expect(tab("programs")).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    { ranked: 1, unranked: 0, hint: { en: "The Excel file has 1 program from your results.", ro: "Fișierul Excel conține 1 program din rezultatele tale." } },
    { ranked: 29, unranked: 2, hint: { en: "The Excel file has 31 programs from your results.", ro: "Fișierul Excel conține 31 de programe din rezultatele tale." } },
  ])("counts $ranked ranked and $unranked other programs in the Excel file in correct grammar", async ({ ranked, unranked, hint }) => {
    const reply = fullResponseV2();
    reply.total = { ranked, unranked };
    reply.matches.splice(ranked);
    reply.unranked.splice(unranked);
    await open(reply);
    await waitFor(() => expect(panelText()).toContain(hint[language]));
  });

  it("says on the universities tab what the results hold for each university", async () => {
    await open(fullResponseV2(), "/compare?tab=universities");
    const { pick } = compare(language);
    const [technical, engineering, , west, elsewhere] = UNIVERSITIES_V2;
    const { labels } = question("fields", language);
    const shown = (item: Item) => textOf(article(item));

    await pick(0, ui.addUniversity, engineering);
    await pick(1, ui.addUniversity, technical);
    await pick(2, ui.addUniversity, west);
    expect(shown(engineering)).toContain(`2 ${ui.matchesHere}`);
    expect(shown(engineering)).toContain(`${ui.bestMatch}: ${A.program_name} (1 ${ui.of} 14)`);
    expect(shown(engineering)).toContain(labels.computing_it);
    expect(shown(engineering)).toContain(labels.business_economics);
    // One ranked program and one without a score.
    expect(shown(technical)).toContain(`2 ${ui.matchesHere}`);
    expect(shown(technical)).toContain(`${ui.bestMatch}: ${C.program_name} (3 ${ui.of} 14)`);
    expect(shown(technical)).toContain(labels.engineering);
    // Only one without a score and without a known field.
    expect(shown(west)).toContain(`1 ${ui.matchesHere}`);
    expect(shown(west)).toContain(texts.noneScored);
    expect(shown(west)).not.toContain(ui.bestMatch);
    for (const label of Object.values(labels)) expect(shown(west)).not.toContain(label);
    for (const each of [engineering, technical]) expect(shown(each)).not.toContain(texts.noneScored);
    for (const each of [engineering, technical, west]) {
      expect(shown(each)).not.toMatch(RAW_CODE);
      expect(shown(each)).not.toMatch(ZERO);
      expect(shown(each)).not.toContain(ui.score);
    }

    await pick(2, comparison(language).named("change", west), elsewhere);
    expect(shown(elsewhere)).toContain(ui.noMatchHere);
    expect(shown(elsewhere)).not.toContain(texts.noneScored);
  });
});

describe("keeping version 2's results", () => {
  const { open, fill, text, offered, slots } = compare("en");
  const signIn = () => localStorage.setItem("access_token", "new-token");
  const requests = (method: string) => server.requests(LATEST, method);

  it("shows them after a reload of the tab, signed out", async () => {
    localStorage.removeItem("access_token");
    await open();
    await reload("/compare");
    await waitFor(() => expect(slots()).toHaveLength(3));
    expect(await offered()).toEqual(ALL);
    await fill(U1); // two need an account
    expect(text(U1)).toContain(TEXT_V2.en.noScore);
    expect(server.requests(LATEST)).toEqual([]);
  });

  it("saves them in the account once, and shows them later from there", async () => {
    signIn();
    await openResultsV2("full", fullResponseV2());
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(JSON.parse(requests("PUT")[0].data)).toEqual({ snapshot: SNAPSHOT_V2 });

    // Another device: only the account has them.
    sessionStorage.clear();
    await reload("/compare");
    await waitFor(() => expect(slots()).toHaveLength(3));
    expect(await offered()).toEqual(ALL);
    await fill(A, U2);
    expect(text(A)).toContain("1 of 14");
    expect(text(U2)).toContain(TEXT_V2.en.notRanked);
    expect(requests("PUT")).toHaveLength(1);
  });

  it("replaces version 1's results in the account", async () => {
    signIn();
    server.account = { saved_at: SAVED_AT, comparison: fullQuizResponse().comparison, snapshot: FRESH_SNAPSHOT };
    await openResultsV2("full", fullResponseV2());
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    await reload("/compare");
    await waitFor(() => expect(slots()).toHaveLength(3));
    expect(await offered()).toEqual(ALL);
  });
});

describe("downloading version 2's results", () => {
  const { open, fill, slots } = compare("en");
  let downloads: string[];
  beforeEach(() => {
    downloads = [];
    localStorage.setItem("access_token", "new-token");
    server.replies[EXPORT] = exportV2("xlsx");
    builders.pdf.mockReset().mockImplementation(async () => new Blob(["pdf"]));
    builders.excel.mockReset().mockImplementation(async () => new Blob(["excel"]));
    URL.createObjectURL = vi.fn(() => "blob:synthetic");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
  });
  afterEach(() => {
    delete (URL as Partial<typeof URL>).createObjectURL;
    delete (URL as Partial<typeof URL>).revokeObjectURL;
  });

  it("asks for the chosen programs, with a score or without, and builds the files from the reply", async () => {
    await open();
    await waitFor(() => expect(slots()).toHaveLength(3));
    await fill(U1, B);
    click(UI.en.pdf);
    await waitFor(() => expect(downloads).toHaveLength(1));
    click(UI.en.excel);
    await waitFor(() => expect(downloads).toHaveLength(2));
    const [pdf, excel] = server.requests(EXPORT).map((config) => JSON.parse(config.data));
    expect([...pdf.program_ids].sort()).toEqual([U1, B].map(({ program_id }) => program_id).sort());
    expect(pdf.format).toBe("pdf");
    expect(excel.format).toBe("xlsx");
    expect(excel.program_ids ?? null).toBeNull();
    expect(builders.pdf.mock.calls[0][0]).toEqual(exportV2("xlsx"));
    expect([...builders.excel.mock.calls[0][1]].sort()).toEqual([U1, B].map(({ program_id }) => program_id).sort());
  });
});

/** Regression guard: version 1's page has none of version 2's words. The rest is in the tests of version 1. */
it.each(LANGUAGES)("leaves version 1's page as it was in %s", async (language) => {
  server.replies[EXPORT] = exportOf("xlsx");
  const { add, openCompare, article, panel, ui } = comparison(language);
  await openResults(language);
  add(SHOWN[0], SHOWN[2]);
  await openCompare();
  const shown = textOf(panel());
  const texts = TEXT_V2[language];
  for (const own of [texts.indexMeaning, texts.noScore, texts.matches, texts.unknowns, texts.goodToKnow, texts.invented, texts.excelHint.split("{n}")[1]]) {
    expect(shown).not.toContain(own);
  }
  expect(textOf(article(SHOWN[0]))).toContain(texts.oldTitles[0]);
  expect(shown).toContain(ui.noChance);
  expect(server.requests(SUBMIT)).toHaveLength(1);
});
