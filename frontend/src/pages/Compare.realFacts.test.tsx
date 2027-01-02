/**
 * The facts of real programs on the comparison page and in the results
 * (docs/decisions/0037-real-programs-in-the-catalog.md, "On the page, in the PDF and in the Excel file", and 0042). Only HTTP is fake.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  FACTS_V2, PROGRAMS_V2, RAW_CODE, TEXT_V2, UNIVERSITIES_V2, comparisonOf, fullResponseV2, withFacts, type FactKey, type FactV2,
  type ProgramV2,
} from "@/test/comparisonV2";
import { LATEST, UNIVERSITIES_URL, comparison, openSite, reload, savedResults, server, textOf } from "@/test/quizResults";
import { card, openResultsV2, type V2Response } from "@/test/quizV2";
import {
  DEADLINE_FORMS, EVERY_FORM, FORM_NAMES, NEW_FACTS, OPENING_WITH_YEAR, OPEN_WORDS, REAL_TEXT, REGULAR, SOURCE_URL, UNKNOWN_FACT,
  ourReading, verifiedFact, wrongTexts,
} from "@/test/realFacts";
import { student } from "@/test/services";
import { signedIn } from "@/test/applications";

const [A, B, C] = PROGRAMS_V2;
type Item = Parameters<ReturnType<typeof comparison>["named"]>[1];
type Facts = Partial<Record<FactKey, FactV2>>;

/** With a package, because many of these compare three programs. */
beforeEach(() => {
  student("application_prep");
  server.replies[UNIVERSITIES_URL] = { universities: UNIVERSITIES_V2, total: UNIVERSITIES_V2.length };
});

describe.each(LANGUAGES)("the facts of real programs on the page in %s", (language: Language) => {
  const text = REAL_TEXT[language];
  const { unknown, verified, ourReading: ours } = TEXT_V2[language];
  const { ui, slotButton, dialog, choose, article } = comparison(language);
  const ofProgram = (program: ProgramV2) => article(program as unknown as Item);

  async function choosePrograms(programs: ProgramV2[]) {
    for (const [position, program] of programs.entries()) {
      await waitFor(() => slotButton(position, ui.addProgram));
      fireEvent.click(slotButton(position, ui.addProgram));
      await waitFor(() => dialog());
      await waitFor(() => choose(program as unknown as Item));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  }
  /** Takes the quiz and compares three programs with these facts. */
  async function compare(...facts: Facts[]) {
    const programs = [A, B, C].slice(0, facts.length);
    const reply = withFacts(fullResponseV2(), Object.fromEntries(programs.map(({ program_id }, index) => [program_id, facts[index]])));
    await openResultsV2("full", reply, language);
    await reload("/compare", language);
    await choosePrograms(programs);
  }
  function fact(program: ProgramV2, key: FactKey) {
    const list = [...ofProgram(program).querySelectorAll("dl")].find((each) => each.querySelectorAll("dt").length === FACTS_V2.length);
    expect(list, `a list of ${FACTS_V2.length} facts`).toBeDefined();
    return list!.querySelectorAll<HTMLElement>("dd")[FACTS_V2.indexOf(key)];
  }
  /** The value without its status and source. */
  const value = (program: ProgramV2, key: FactKey) => textOf(fact(program, key)).split(verified)[0].trim();

  it("say each form of a deadline as agreed", async () => {
    for (let first = 0; first < FORM_NAMES.length; first += 3) {
      const names = FORM_NAMES.slice(first, first + 3);
      await compare(...names.map((name) => ({ application_deadlines: verifiedFact([DEADLINE_FORMS[name]]) })));
      names.forEach((name, index) => expect(value([A, B, C][index], "application_deadlines"), name).toBe(text.deadlines[name]));
    }
  }, 30_000);

  it("list several deadlines, and both ends when it opens in a known year", async () => {
    await compare({ application_deadlines: verifiedFact(EVERY_FORM) }, { application_deadlines: verifiedFact([OPENING_WITH_YEAR]) });
    expect(value(A, "application_deadlines")).toBe(FORM_NAMES.map((name) => text.deadlines[name]).join("; "));
    expect(value(B, "application_deadlines")).toMatch(new RegExp(text.openingWithYear));
    expect(textOf(ofProgram(A))).not.toMatch(RAW_CODE);
  });

  it("say for whom a deadline is", async () => {
    await compare(...(["eu_eea", "other", "everyone"] as const).map((who) => ({ application_deadlines: verifiedFact([{ ...REGULAR, who }]) })));
    const shown = [A, B, C].map((program) => value(program, "application_deadlines"));
    expect(new Set(shown).size).toBe(3);
    const day = text.deadlines["with a year"].split(" (")[0];
    for (const each of shown) expect(each).toMatch(new RegExp(`^${day} \\(\\p{L}.*\\)$`, "u"));
  });

  it("ask to check the date only where a deadline is known", async () => {
    await compare({ application_deadlines: verifiedFact([REGULAR]) }, { tuition_annual_eur: verifiedFact(0) });
    expect(textOf(ofProgram(A))).toContain(text.check);
    expect(textOf(ofProgram(B))).not.toContain(text.check);
  });

  it("have a link to the page of the source and the day it was read", async () => {
    await compare({ application_deadlines: verifiedFact([REGULAR]), semester_fee_eur: verifiedFact({ amount: 365.1 }) });
    for (const key of ["application_deadlines", "semester_fee_eur"] as const) {
      expect(within(fact(A, key)).getByRole("link")).toHaveAttribute("href", SOURCE_URL);
      expect(textOf(fact(A, key)), key).toMatch(/29.*2026|2026.*29/);
    }
  });

  it("say that a value is our reading of the page, with its source like a verified one", async () => {
    await compare({ theory_practice: ourReading("balanced"), class_size: verifiedFact("small") });
    const shown = fact(A, "theory_practice");
    expect(textOf(shown)).toMatch(new RegExp(`^\\p{L}{3}.*${ours}.*2027-2028.*`, "u"));
    expect(textOf(shown)).toMatch(/29.*2026|2026.*29/);
    expect(within(shown).getByRole("link")).toHaveAttribute("href", SOURCE_URL);
    expect(textOf(shown)).not.toContain(verified);
    expect(textOf(fact(A, "class_size"))).not.toContain(ours);
  });

  it("say under a dorm and a scholarship that not every student gets one, only where there is one", async () => {
    await compare(
      { dorm: verifiedFact(true), scholarship: verifiedFact(true), entrance_exam: verifiedFact(true) },
      { dorm: verifiedFact(false), scholarship: UNKNOWN_FACT },
      { dorm: UNKNOWN_FACT, scholarship: verifiedFact(true) });
    const withNote = [A, B, C].map((program) => FACTS_V2.filter((key) => textOf(fact(program, key)).includes(text.notEveryStudent)));
    expect(withNote).toEqual([["scholarship", "dorm"], [], ["scholarship"]]);
  });

  it("show 7 semesters as three and a half years, also in the results", async () => {
    const reply = withFacts(fullResponseV2(), { [A.program_id]: { duration_years: verifiedFact(3.5) } });
    reply.matches[0].duration_years = 3.5;
    await openResultsV2("full", reply, language);
    expect(textOf(card(reply.matches[0]))).toMatch(new RegExp(text.halfYears));
    await reload("/compare", language);
    await choosePrograms([A]);
    expect(value(A, "duration_years")).toBe(text.halfYear);
  });

  it("say that an unknown tuition or fact is unknown, and that a tuition of 0 is 0", async () => {
    await compare({ tuition_annual_eur: verifiedFact(0) }, { tuition_annual_eur: UNKNOWN_FACT });
    expect(value(A, "tuition_annual_eur")).toBe("0");
    for (const key of ["tuition_annual_eur", ...NEW_FACTS] as const) expect(value(B, key), key).toBe(unknown);
  });

  it("say the fee, the places, the Bac profiles and another language in words", async () => {
    const shown: string[] = [];
    for (let first = 0; first < OPEN_WORDS.length; first += 3) {
      const some = OPEN_WORDS.slice(first, first + 3);
      await compare(...some.map(({ key, value: known }) => ({ [key]: verifiedFact(known) })));
      some.forEach(({ key }, index) => shown.push(value([A, B, C][index], key)));
    }
    expect(wrongTexts(shown, text, unknown)).toEqual([]);
  }, 30_000);

  it("are unknown in a comparison that was saved before them, which still opens", async () => {
    signedIn();
    const reply: V2Response = fullResponseV2();
    const old = structuredClone(comparisonOf(reply));
    for (const program of old.programs) for (const key of NEW_FACTS) delete program.facts[key];
    server.replies[`GET ${LATEST}`] = { ...savedResults(), comparison: old };
    await openSite("/compare", language);
    await choosePrograms([A, B]);
    for (const program of [A, B]) {
      expect(textOf(ofProgram(program))).toContain(program.university_name);
      expect(textOf(ofProgram(program))).not.toMatch(RAW_CODE);
      for (const key of NEW_FACTS) expect(value(program, key), key).toBe(unknown);
    }
  });
});
