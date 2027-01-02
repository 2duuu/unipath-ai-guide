/**
 * "Estimate the costs" on version 2's full results, on the comparison and in the list of applications, and the line on the packages
 * (docs/decisions/0036-cost-calculator.md, "Links from other pages" and "The service", and 0040-two-packages.md). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import countedText from "@/test/countedText.json";
import { PROGRAMS_V2, UNIVERSITIES_V2, fullResponseV2, type ProgramV2 } from "@/test/comparisonV2";
import { PACKAGE_INFO, UNIVERSITIES_URL, address, comparison, expectPath, openSite, reload, server, textOf, visit } from "@/test/quizResults";
import { openResultsV2 } from "@/test/quizV2";
import { addApplication, onPage, pageHeading } from "@/test/applications";
import { say } from "@/test/documents";
import { cardOf } from "@/test/services";
import { flush, main } from "@/test/training";
import {
  CALCULATOR, COST_TEXT, ESTIMATES, content, costAccount, field, findTitle, findTotal, listed, saved, savedContent, signedIn,
} from "@/test/costs";

type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
interface Program { program_name: string; university_name: string }
const [A, B] = PROGRAMS_V2;
const TYPED = { program_name: "Synthetic Robotics", university_name: "Synthetic Academy" };

beforeEach(() => {
  server.replies[UNIVERSITIES_URL] = { universities: UNIVERSITIES_V2, total: UNIVERSITIES_V2.length };
});

async function openComparison(language: Language) {
  await openResultsV2("full", fullResponseV2(), language);
  await reload("/compare", language);
  const { ui, slotButton, choose } = comparison(language);
  for (const [position, program] of [A, B].entries()) {
    await waitFor(() => slotButton(position, ui.addProgram));
    fireEvent.click(slotButton(position, ui.addProgram));
    await screen.findByRole("dialog");
    await waitFor(() => choose(program as unknown as Named));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
  // Only a student with an account compares two, after pressing the button (docs/decisions/0040-two-packages.md).
  if (localStorage.getItem("access_token") !== null) fireEvent.click(await screen.findByRole("button", { name: countedText[language].button }));
}
async function openApplications(language: Language) {
  await openSite("/applications", language);
  await pageHeading(language);
  await waitFor(() => expect(textOf(main())).toContain(TYPED.program_name));
}
const PLACES: { place: string; tier: "free" | "application_prep"; open: (language: Language) => Promise<unknown>; programs: Program[] }[] = [
  { place: "the full results", tier: "free", open: (language) => openResultsV2("full", fullResponseV2(), language), programs: PROGRAMS_V2 as ProgramV2[] },
  { place: "the comparison", tier: "free", open: openComparison, programs: [A, B] },
  { place: "the applications", tier: "application_prep", open: openApplications, programs: [TYPED] },
];
/** Links or buttons, in the order of the page. Their name may go on with the program, for a screen reader. */
const toCosts = (language: Language) => [...document.querySelectorAll<HTMLElement>("a, button")]
  .filter((each) => onPage(each) && (each.getAttribute("aria-label") ?? textOf(each)).startsWith(COST_TEXT[language].estimate));
const ready = (language: Language, count: number) => waitFor(() => expect(toCosts(language)).toHaveLength(count));

describe.each(PLACES)("on $place", ({ place, tier, open, programs }) => {
  it.each(LANGUAGES)("each program has a way to a new estimate with its two names, in %s", async (language) => {
    signedIn(tier);
    if (place === "the applications") addApplication(TYPED);
    await open(language);
    await ready(language, programs.length);
    fireEvent.click(toCosts(language)[0]);
    await expectPath(CALCULATOR);
    await findTotal(language);
    const { program_name, university_name } = programs[0];
    expect(field(COST_TEXT[language].program)).toHaveValue(program_name);
    expect(field(COST_TEXT[language].university)).toHaveValue(university_name);
    await waitFor(() => expect(savedContent()).toEqual(content({ program: program_name, university: university_name })));
    expect(address(), "no name in the address").toBe(CALCULATOR);
  });

  it("does not wait for the package, which can fail to load", async () => {
    signedIn(tier);
    server.failures[PACKAGE_INFO] = { status: 500 };
    if (place === "the applications") addApplication(TYPED);
    await open("en");
    await ready("en", programs.length);
  });
});

it.each(PLACES.filter(({ place }) => place !== "the applications"))("on $place, nothing is there for a signed-out student", async ({ open, programs }) => {
  await open("en");
  await waitFor(() => expect(textOf(document.body)).toContain(programs[0].program_name));
  await flush();
  expect(toCosts("en")).toEqual([]);
});

describe("a new estimate from another page", () => {
  it("is made once for each click, also after a reload or going back and forward", async () => {
    signedIn("application_prep");
    addApplication(TYPED);
    await openApplications("en");
    await ready("en", 1);
    fireEvent.click(toCosts("en")[0]);
    await findTotal();
    await waitFor(() => expect(costAccount.estimates).toHaveLength(1));
    await visit(-1);
    await ready("en", 1);
    await visit(1);
    await findTitle();
    await flush();
    expect(costAccount.estimates).toHaveLength(1);
    // A reload keeps the state of the address, which openSite would clear.
    const { state } = window.history;
    const { replaceState } = window.history;
    window.history.replaceState = function (this: History, given, unused, url) { replaceState.call(this, given ?? state, unused, url); };
    try {
      await reload(CALCULATOR);
    } finally {
      window.history.replaceState = replaceState;
    }
    await findTitle();
    await flush();
    expect(costAccount.estimates).toHaveLength(1);
    expect(server.requests(ESTIMATES, "POST")).toHaveLength(1);

    await visit("/applications");
    await ready("en", 1);
    fireEvent.click(toCosts("en")[0]);
    await waitFor(() => expect(costAccount.estimates).toHaveLength(2));
  });

  it("is not made for a free student who has three, and the list says why", async () => {
    signedIn("free");
    for (let count = 0; count < 3; count++) saved();
    await openResultsV2("full", fullResponseV2(), "en");
    await ready("en", PROGRAMS_V2.length);
    fireEvent.click(toCosts("en")[0]);
    await expectPath(CALCULATOR);
    await waitFor(() => expect(textOf(main())).toContain(say(COST_TEXT.en.freeLimit, { free: 3, n: 10 })));
    expect(costAccount.estimates).toHaveLength(3);
    expect(server.requests(ESTIMATES, "POST")).toEqual([]);
  });

  it("is not made when the package has no room, and the list says why", async () => {
    signedIn("application_prep");
    addApplication(TYPED);
    for (let count = 0; count < 10; count++) saved();
    await openApplications("en");
    await ready("en", 1);
    fireEvent.click(toCosts("en")[0]);
    await expectPath(CALCULATOR);
    await waitFor(() => expect(textOf(main())).toContain(say(COST_TEXT.en.limit, { n: 10 })));
    expect(listed()).toHaveLength(10);
    expect(costAccount.estimates).toHaveLength(10);
  });
});

it.each(LANGUAGES)("the package says what the calculator does, in %s", async (language) => {
  await openSite("/packages", language);
  expect(textOf(await cardOf(language, "free"))).toContain(COST_TEXT[language].line);
});
