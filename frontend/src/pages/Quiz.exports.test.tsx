/**
 * PDF and Excel export controls on the comparison page (docs/contracts.md, "Exports on the results
 * page", moved by "Comparison page"). The files themselves are tested in src/lib/comparison/.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { EXPORT, UI, address, click, comparison, openResults, server, statusText, stored, storedLocally, visited } from "@/test/quizResults";
import { student } from "@/test/services";
import { LANGUAGES, SHOWN, SNAPSHOT, exportOf, type Language } from "@/test/comparisonFixtures";
import type { ComparisonExport } from "@/types/quiz";

const builders = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const [A, B, C, D, E] = SHOWN;
const FORMATS = ["pdf", "excel"] as const;
const REPLY = exportOf("pdf");
const FILES = {
  en: { pdf: "UniHub_comparison_", excel: "UniHub_programs_" },
  ro: { pdf: "UniHub_comparatie_", excel: "UniHub_programe_" },
};
let downloads: { name: string; href: string }[];
let blobs: unknown[];

beforeEach(() => {
  downloads = [];
  blobs = [];
  builders.pdf.mockReset().mockImplementation(async () => new Blob(["pdf"]));
  builders.excel.mockReset().mockImplementation(async () => new Blob(["excel"]));
  server.replies[EXPORT] = REPLY;
  URL.createObjectURL = vi.fn((blob) => `blob:synthetic-${blobs.push(blob)}`);
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, href: this.href });
  });
});
afterEach(() => {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

const signIn = () => localStorage.setItem("access_token", "synthetic-access");
const button = (language: Language, format: (typeof FORMATS)[number]) => screen.getByRole("button", { name: UI[language][format] });
const group = (language: Language = "en") => screen.getByRole("group", { name: UI[language].group });
const box = (program: (typeof SHOWN)[number], language: Language = "en") =>
  within(group(language)).getByRole("checkbox", { name: `${program.program_name}, ${program.university_name}` });
const { add, openCompare, backToResults } = comparison();

describe("choosing the programs in the PDF", () => {
  it("offers every shown program, starts with the selection, and allows more than three with a package", async () => {
    student("application_prep");
    await openResults();
    await openCompare();
    expect(within(group()).getAllByRole("checkbox")).toHaveLength(SHOWN.length);
    expect(button("en", "pdf")).toBeDisabled(); // nothing chosen
    expect(button("en", "excel")).toBeEnabled();

    await backToResults();
    add(A, C);
    await openCompare();
    for (const program of SHOWN) {
      if (program === A || program === C) expect(box(program)).toBeChecked();
      else expect(box(program)).not.toBeChecked();
    }
    for (const program of [B, D, E]) fireEvent.click(box(program));
    fireEvent.click(box(C));
    click(UI.en.pdf);

    await waitFor(() => expect(downloads).toHaveLength(1));
    const body = JSON.parse(server.requests(EXPORT)[0].data);
    expect(Object.keys(body).sort()).toEqual(["format", "program_ids", "snapshot"]);
    expect([...body.program_ids].sort()).toEqual([A, B, D, E].map(({ program_id }) => program_id).sort());

    for (const program of [A, B, D, E]) fireEvent.click(box(program));
    expect(button("en", "pdf")).toBeDisabled();
    // The PDF choice does not change the comparison.
    comparison().expectSelected(A, C);
  });
});

/** COMPARE-7: the file highlights the best of these. */
it("gives the Excel file the programs in the comparison, not those ticked for the PDF", async () => {
  student("application_prep"); // without one, a third box cannot be ticked
  await openResults();
  add(C, B);
  await openCompare();
  fireEvent.click(box(A));
  fireEvent.click(box(B));
  click(UI.en.excel);
  await waitFor(() => expect(downloads).toHaveLength(1));
  const [data, selected] = builders.excel.mock.calls[0];
  expect(data).toEqual(REPLY);
  expect([...(selected ?? [])].sort()).toEqual([B, C].map(({ program_id }) => program_id).sort());

  // The comparison at the time of the download counts.
  fireEvent.click(comparison().slotButton(0, comparison().named("remove", C)));
  fireEvent.click(comparison().slotButton(0, comparison().named("remove", B)));
  await waitFor(() => expect(button("en", "excel")).toBeEnabled());
  click(UI.en.excel);
  await waitFor(() => expect(downloads).toHaveLength(2));
  expect(builders.excel.mock.calls[1][1] ?? []).toEqual([]);
});

describe.each(LANGUAGES)("exporting in %s", (language) => {
  const { ui, add, expectSelected, openCompare } = comparison(language);

  it.each(FORMATS)("downloads the %s from the server's reply, with no personal data in the name", async (format) => {
    signIn(); // before the site opens: a sign-in in another tab does not count here
    await openResults(language);
    add(B, A);
    await openCompare();
    click(ui[format]);

    await waitFor(() => expect(downloads).toHaveLength(1));
    const [config] = server.requests(EXPORT);
    expect(server.requests(EXPORT)).toHaveLength(1);
    expect([config.method, config.params]).toEqual(["post", undefined]);
    expect(config.headers.get("Authorization")).toBe("Bearer synthetic-access");
    const { program_ids, ...body } = JSON.parse(config.data);
    expect(body).toEqual({ format: format === "pdf" ? "pdf" : "xlsx", snapshot: SNAPSHOT });
    if (format === "pdf") expect([...program_ids].sort()).toEqual([A.program_id, B.program_id].sort());
    else expect(program_ids).toBeUndefined();

    expect(builders[format]).toHaveBeenCalledTimes(1);
    expect(builders[format].mock.calls[0][0]).toEqual(REPLY);
    expect(blobs).toEqual([await builders[format].mock.results[0].value]);
    const extension = format === "pdf" ? "pdf" : "xlsx";
    expect(downloads[0].name).toMatch(new RegExp(`^${FILES[language][format]}\\d{4}-\\d{2}-\\d{2}\\.${extension}$`));
    expect(downloads[0].href).toBe("blob:synthetic-1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(FORMATS)("asks a signed-out student to sign in before the %s, without a request", async (format) => {
    await openResults(language);
    add(A);
    await openCompare();
    click(ui[format]);

    const link = within(await screen.findByRole("alert")).getByRole("link", { name: ui.signIn });
    expect(link.getAttribute("target") ?? "_self").toBe("_self"); // docs/contracts.md, "Signing in from the results"
    expect(link.getAttribute("href")).toMatch(/^\/login/);
    expect(server.requests(EXPORT)).toEqual([]);
    expect(downloads).toEqual([]);
    expectSelected(A);
  });

  it.each([
    { status: 401, link: "signIn", path: /^\/login/ },
    { status: 400, message: { en: /expired/i, ro: /expirat/i } },
    { status: 500, message: { en: /try again/i, ro: /încearc|reîncearc/i } },
    { status: undefined, message: { en: /try again/i, ro: /încearc|reîncearc/i } }, // no connection
  ] as { status?: number; link?: "signIn"; path?: RegExp; message?: Record<Language, RegExp> }[])(
    "explains a failure with status $status and keeps the results", async ({ status, link, path, message }) => {
      signIn();
      server.failures[EXPORT] = { status, detail: "Synthetic server text" };
      await openResults(language);
      add(A);
      await openCompare();
      click(ui.excel);

      const alert = await screen.findByRole("alert"); // exactly one: not the quiz's own expired-session notice
      if (link) {
        const found = within(alert).getByRole("link", { name: ui[link] });
        expect(found.getAttribute("target") ?? "_self").toBe("_self");
        expect(found.getAttribute("href")).toMatch(path!);
      } else {
        expect(alert).toHaveTextContent(message![language]);
        expect(within(alert).queryByRole("link")).not.toBeInTheDocument();
      }
      expect(alert).not.toHaveTextContent("Synthetic server text");
      expect(downloads).toEqual([]);
      expectSelected(A);

      // The next attempt can succeed, and clears the message.
      server.failures = {};
      await waitFor(() => expect(button(language, "excel")).toBeEnabled());
      click(ui.excel);
      await waitFor(() => expect(downloads).toHaveLength(1));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

  it("disables both buttons and says so while a file is prepared", async () => {
    signIn();
    let finish!: (reply: ComparisonExport) => void;
    server.replies[EXPORT] = new Promise<ComparisonExport>((resolve) => (finish = resolve));
    await openResults(language);
    add(A);
    await openCompare();
    const before = statusText();
    click(ui.pdf);

    await waitFor(() => expect(button(language, "pdf")).toBeDisabled());
    expect(button(language, "excel")).toBeDisabled();
    expect(statusText()).not.toBe(before);
    expect(statusText()).toMatch(/\p{L}{3}/u);

    finish(REPLY);
    await waitFor(() => expect(button(language, "pdf")).toBeEnabled());
    expect(button(language, "excel")).toBeEnabled();
    expect(downloads).toHaveLength(1);
  });
});

it("reports a file that could not be built and lets the student try again", async () => {
  signIn();
  builders.excel.mockRejectedValueOnce(new Error("Synthetic builder failure"));
  await openResults();
  await openCompare();
  click(UI.en.excel);

  expect(await screen.findByRole("alert")).toHaveTextContent(/try again/i);
  expect(screen.queryByText(/Synthetic builder failure/)).not.toBeInTheDocument();
  expect(button("en", "excel")).toBeEnabled();
});

it("keeps the snapshot out of URLs and localStorage", async () => {
  signIn();
  await openResults();
  add(A);
  await openCompare();
  const writes = stored.length;
  for (const format of FORMATS) {
    click(UI.en[format]);
    await waitFor(() => expect(button("en", format)).toBeEnabled());
  }
  await waitFor(() => expect(downloads).toHaveLength(2));

  const urls = [...server.sent.map(({ url, params }) => JSON.stringify([url, params])), ...downloads.map(({ href }) => href),
    ...server.fetched, ...visited];
  expect(address()).toBe("/compare");
  expect(urls.join()).not.toContain(SNAPSHOT);
  expect(stored.slice(writes)).toEqual([]);
  expect(storedLocally.join()).not.toContain(SNAPSHOT);
});
