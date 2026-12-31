/**
 * Downloading an estimate: how many files are left, and what happens while one is made (docs/decisions/0036-cost-calculator.md, "Limits" and
 * "The files"). Everything is real except HTTP and the clock. What is in the files: Costs.files.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { hold, links, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import { alerts, catchDownloads, flush, main, page, resetDownloads, type Download } from "@/test/training";
import { COST_TEXT, EXAMPLE, EXPORTS, costAccount, expectTotals, atLeast, exported, openSaved, signedIn, startClock, type Tier } from "@/test/costs";

vi.setConfig({ testTimeout: 30_000 }); // some make several files
let downloads: Download[];
beforeEach(() => {
  startClock();
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  vi.unstubAllGlobals();
});

const FORMATS = ["pdf", "xlsx"] as const;
type Format = (typeof FORMATS)[number];
const own = COST_TEXT.en.files;
const button = (format: Format, language: Language = "en") => page().getByRole<HTMLButtonElement>("button", { name: COST_TEXT[language].files[format] });
const start = (format: Format, language?: Language) => fireEvent.click(button(format, language));
const pageSays = (text: string) => waitFor(() => expect(textOf(main())).toContain(text), { timeout: 10_000 });
const left = (language: Language, n: number, limit = 3) => say(COST_TEXT[language].files.left, { left: n, limit });
const PRIVATE = { ...EXAMPLE, program: "Private synthetic program" };
async function open(tier: Tier = "decision_clarity", used = 0, language: Language = "en") {
  signedIn(tier);
  costAccount.exports = Array.from({ length: used }, (_, index) => `earlier-key-${index}`);
  await openSaved(PRIVATE, language);
}

describe.each(LANGUAGES)("downloading in %s", (language) => {
  const text = COST_TEXT[language].files;

  it("gives a file after the server has agreed, and each one is an export", async () => {
    await open("decision_clarity", 0, language);
    expect(page().getByRole("heading", { level: 2, name: text.title })).toBeInTheDocument();
    expect(textOf(main()), "it is about the student").not.toMatch(/\bparent|părin/i);
    await pageSays(left(language, 3));
    for (const [index, format] of FORMATS.entries()) {
      const release = hold(`POST ${EXPORTS}`);
      start(format, language);
      await pageSays(text.preparing);
      await waitFor(() => expect(exported()).toHaveLength(index + 1), { timeout: 10_000 });
      await flush();
      expect(downloads, "nothing before the answer").toHaveLength(index);
      await release();
      await pageSays(text.ready);
      expect(textOf(main())).not.toContain(text.preparing);
      expect(downloads[index].name).toBe(`${text.name}-2027-01-10.${format}`);
      await pageSays(left(language, 2 - index));
    }
    expect(downloads).toHaveLength(2);
    const sent = exported();
    expect(sent).toEqual(FORMATS.map((format) => ({ format, key: expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/) })));
    expect(sent[0].key).not.toBe(sent[1].key);
    expect(alerts()).toBe("");
  });

  it("says when none is left, with a way to the packages", async () => {
    await open("decision_clarity", 2, language);
    await pageSays(left(language, 1));
    expect(textOf(main())).not.toContain(text.usedAll);
    expect(links("/packages")).toEqual([]);
    start("pdf", language);
    await pageSays(text.usedAll);
    for (const format of FORMATS) expect(button(format, language)).toBeDisabled();
    expect(links("/packages")).toHaveLength(1);
    expect(downloads).toHaveLength(1);
  });

  it("has no limit in the highest package", async () => {
    await open("guided_support", 25, language);
    await pageSays(text.unlimited);
    start("xlsx", language);
    await pageSays(text.ready);
    for (const format of FORMATS) expect(button(format, language)).toBeEnabled();
    expect(textOf(main())).not.toContain(text.usedAll);
    expect(links("/packages")).toEqual([]);
  });
});

it("has more exports with a higher package, less those used before", async () => {
  await open("application_prep", 3);
  await pageSays(left("en", 7, 10));
});

it("has none left after a change to a package with fewer than were used", async () => {
  await open("decision_clarity", 5);
  await pageSays(own.usedAll);
  expect(textOf(main())).not.toMatch(/-\d/);
  for (const format of FORMATS) expect(button(format)).toBeDisabled();
});

it("is not there without the package", async () => {
  await open("free");
  await expectTotals("en", { month: atLeast("en", 850) });
  expect(textOf(main())).not.toContain(own.title);
  for (const format of FORMATS) expect(page().queryByRole("button", { name: own[format] })).toBeNull();
});

describe("a file that fails", () => {
  const tryAgain = () => page().getByRole("button", { name: COST_TEXT.en.tryAgain });

  it.each([{ status: 500 }, {}])("because of the request (%j) can be tried again with the same key", async (failure) => {
    await open();
    costAccount.exportFailure = failure;
    start("pdf");
    await waitFor(() => expect(alerts()).not.toBe(""), { timeout: 10_000 });
    expect(alerts()).not.toContain("Synthetic detail");
    expect(downloads).toEqual([]);
    expect(textOf(main())).not.toContain(own.preparing);
    costAccount.exportFailure = null;
    fireEvent.click(tryAgain());
    await pageSays(own.ready);
    expect(downloads.map(({ name }) => name)).toEqual(["cost-estimate-2027-01-10.pdf"]);
    const [first, second, ...more] = exported();
    expect(second).toEqual(first);
    expect(more).toEqual([]);
    expect(alerts()).toBe("");
    await pageSays(left("en", 2));
  });

  it("because it could not be made costs no export", async () => {
    await open();
    // Excel only: jsPDF swallows this error.
    const RealBlob = globalThis.Blob;
    globalThis.Blob = class { constructor() { throw new Error("Synthetic failure"); } } as unknown as typeof Blob;
    try {
      start("xlsx");
      await waitFor(() => expect(alerts()).not.toBe(""), { timeout: 10_000 });
    } finally {
      globalThis.Blob = RealBlob;
    }
    expect(alerts()).not.toContain("Synthetic failure");
    expect(exported()).toEqual([]);
    fireEvent.click(tryAgain());
    await pageSays(own.ready);
    expect(downloads).toHaveLength(1);
    await pageSays(left("en", 2));
  });

  it("because another tab used the last export is not downloaded", async () => {
    await open("decision_clarity", 2);
    costAccount.exports.push("key-of-another-tab");
    start("xlsx");
    await pageSays(own.usedAll);
    expect(downloads).toEqual([]);
    for (const format of FORMATS) expect(button(format)).toBeDisabled();
  });
});
