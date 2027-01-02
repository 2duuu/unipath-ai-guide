/**
 * Five free comparisons of two programs, with an account (docs/decisions/0040-two-packages.md, "How many times").
 * Everything is real except HTTP and the PDF's builder. The server: backend/tests/core/test_comparisons.py.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { dictionaries } from "@/i18n";
import { LANGUAGES, SHOWN, UNIVERSITIES, exportOf, type Language } from "@/test/comparisonFixtures";
import countedText from "@/test/countedText.json";
import {
  COMPARISONS, EXPORT, PACKAGE_INFO, authenticate, comparison, expectPath, openResults, openSite, packageInfo, packageLinks, reload, savedResults, server,
  signOut, textOf, visit,
} from "@/test/quizResults";
import { PAID, student, type Tier } from "@/test/services";

const builders = vi.hoisted(() => ({ pdf: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));

const [A, B, C, D] = SHOWN;
type Program = (typeof SHOWN)[number];
const pair = (...programs: Program[]) => programs.map(({ program_id }) => program_id).sort((a, b) => a - b);
/** Pairs of programs that are not in these results. */
const gone = (count: number) => Array.from({ length: count }, (_, index) => [900_001, 900_002 + index]);
const posts = () => server.requests(COMPARISONS, "POST").map(({ data }) => JSON.parse(data).program_ids.sort((a: number, b: number) => a - b));
/** What could still happen by itself. */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

function site(language: Language = "en") {
  const page = comparison(language);
  const text = countedText[language];
  const says = () => textOf(page.panel());
  const button = () => within(page.panel()).queryByRole("button", { name: text.button });
  /** The names of the buttons for counted pairs. */
  const nameOf = (...programs: Program[]) => programs.map(page.label).join(" + ");
  return {
    ...page, text, says, button, nameOf,
    left: (n: number) => text.uses.replace("{n}", String(n)),
    pdfLeft: (n: number) => text.pdfUses.replace("{n}", String(n)),
    listed: (n: number) => text.list.replace("{n}", String(n)),
    pairs: () => within(page.panel()).queryAllByRole("button").map((each) => each.getAttribute("aria-label") ?? textOf(each)).filter((name) => name.includes(" + ")),
    box: (program: Program) => within(screen.getByRole("group", { name: page.ui.group })).getByRole("checkbox", { name: page.label(program) }),
    /** From the quiz to the comparison page with these programs, without pressing anything there. */
    open: async (...programs: Program[]) => {
      await openResults(language);
      page.add(...programs);
      await page.openCompare({ press: false });
      return dictionaries[language];
    },
    pick: async (position: number, program: Program) => {
      fireEvent.click(page.slotButton(position, page.ui.addProgram));
      await screen.findByRole("dialog");
      page.choose(program);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    },
    /** Nothing about counting. */
    expectNothingCounted: () => {
      for (const each of Object.values(text)) expect(says()).not.toContain(each.split("{n}")[0]);
    },
  };
}
const changePackage = (tier: Tier) => act(async () => {
  server.replies[PACKAGE_INFO] = packageInfo(tier);
  window.dispatchEvent(new CustomEvent("packageUpdated"));
});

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

describe.each(LANGUAGES)("the comparison of a free student in %s", (language) => {
  const page = site(language);
  const { ui, text, says, button, open, expectSelected } = page;

  it("counts a pair only when the student presses the button, and then once", async () => {
    student("free");
    server.comparisons = gone(2);
    await open(A, B);
    await waitFor(() => expect(says()).toContain(page.left(3)));
    await settle();
    expect(posts()).toEqual([]);
    expect(page.articles()).toEqual([]);
    expect(says()).not.toContain(text.none);

    fireEvent.click(button()!);
    await waitFor(() => expectSelected(A, B));
    expect(page.articles()).toHaveLength(2);
    expect(posts()).toEqual([pair(A, B)]);
    expect(button()).toBeNull();
    expect(says()).not.toContain(page.left(3));
    expect(says()).not.toContain(page.left(2));
    await waitFor(() => {
      const focused = document.activeElement!;
      expect(focused.contains(page.articles()[0]) || page.articles()[0].contains(focused), "the focus is on the programs").toBe(true);
      expect(focused.contains(page.slots()[0]), "and not on the whole page").toBe(false);
    });
    expect(says()).toContain(page.listed(3));

    // The same two in the other order.
    fireEvent.click(page.slotButton(0, page.named("remove", A)));
    await waitFor(() => expectSelected(B));
    await page.pick(1, A);
    await waitFor(() => expectSelected(B, A));
    expect(page.articles()).toHaveLength(2);
    expect(posts()).toHaveLength(1);
  });

  it("has no button when none is left, and opens the counted pairs again without counting", async () => {
    student("free");
    server.comparisons = [...gone(2), [A.program_id, 900_009].sort((a, b) => a - b), pair(C, D), pair(B, C)];
    await open(A, B);
    await waitFor(() => expect(says()).toContain(text.none));
    expect(button()).toBeNull();
    expect(page.articles()).toEqual([]);
    expect(packageLinks(page.panel()).map(textOf)).toContain(text.unlimited);

    // Only pairs whose programs are both in the results.
    expect(says()).toContain(page.listed(5));
    expect(page.pairs()).toHaveLength(2);
    // The order of the two names is open.
    const name = [page.nameOf(C, D), page.nameOf(D, C)].find((each) => page.pairs().includes(each));
    expect(name, page.pairs().join()).toBeDefined();
    fireEvent.click(within(page.panel()).getByRole("button", { name }));
    await waitFor(() => expect(page.articles()).toHaveLength(2));
    for (const program of [C, D]) expect(page.article(program)).toBeInTheDocument();
    expect(says()).not.toContain(text.unlimited);
    expect(posts()).toEqual([]);
  });

  it("asks a signed-out student to sign in, and has the same programs afterwards, still not counted", async () => {
    const copy = await open(C, A);
    expect(says()).toContain(text.signedOut);
    expect(button()).toBeNull();
    expectSelected(C, A);
    expect(server.requests(COMPARISONS)).toEqual([]);
    expect(says()).not.toContain(text.list.split("{n}")[0]);

    fireEvent.click(within(page.panel()).getByRole("link", { name: ui.signIn }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/compare");
    await waitFor(() => expect(says()).toContain(page.left(5)));
    expectSelected(C, A);
    expect(says()).not.toContain(text.signedOut);
    await settle();
    expect(posts()).toEqual([]);
    fireEvent.click(button()!);
    await waitFor(() => expect(page.articles()).toHaveLength(2));
  });

  it("says that the PDF of two programs counts, and lists the pair after the download", async () => {
    student("free");
    await open(A);
    await settle();
    expect(page.articles()).toHaveLength(1); // one program never counts
    page.expectNothingCounted();
    fireEvent.click(page.box(C));
    await waitFor(() => expect(says()).toContain(page.pdfLeft(5)));
    fireEvent.click(screen.getByRole("button", { name: ui.pdf }));
    await waitFor(() => expect(builders.pdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(says()).toContain(page.listed(1)));
    expect(page.pairs()).toHaveLength(1);
    expect(says()).not.toContain(text.pdfUses.split("{n}")[0]);
    expect(posts(), "the server counts it with the file").toEqual([]);
  });

  it("has no PDF of an uncounted pair when none is left", async () => {
    student("free");
    server.comparisons = [...gone(4), pair(A, D)];
    await open(A);
    const pdf = () => screen.getByRole("button", { name: ui.pdf });
    await waitFor(() => expect(says()).toContain(page.listed(5)));
    expect(pdf()).toBeEnabled();
    fireEvent.click(page.box(C));
    await waitFor(() => expect(says()).toContain(text.noneHere));
    expect(says(), "the list is above the downloads").not.toContain(text.none);
    expect(pdf()).toBeDisabled();
    expect(says()).not.toContain(text.pdfUses.split("{n}")[0]);
    expect(screen.getByRole("button", { name: ui.excel })).toBeEnabled();

    fireEvent.click(page.box(C));
    fireEvent.click(page.box(D)); // a counted pair
    expect(pdf()).toBeEnabled();
    expect(says()).not.toContain(text.noneHere);
  });

  it("says that none is left, and not below, when another tab used the last one", async () => {
    student("free");
    server.comparisons = gone(4);
    await open(A, B);
    await waitFor(() => expect(button()).not.toBeNull());
    server.comparisons = gone(5);
    fireEvent.click(button()!);
    await waitFor(() => expect(says()).toContain(page.listed(5)));
    expect(says()).toContain(text.noneHere);
    expect(says(), "no pair is in these results").not.toContain(text.none);
    expect(button()).toBeNull();
    expect(page.articles()).toEqual([]);
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: ui.pdf })).toBeDisabled();
  });

  it("says the same when another tab used the last one before the PDF", async () => {
    student("free");
    server.comparisons = gone(4);
    await open(A);
    fireEvent.click(page.box(C));
    await waitFor(() => expect(says()).toContain(page.pdfLeft(1)));
    server.comparisons = gone(5);
    fireEvent.click(screen.getByRole("button", { name: ui.pdf }));
    await waitFor(() => expect(says()).toContain(text.noneHere));
    expect(says()).not.toContain(text.none);
    expect(screen.getByRole("button", { name: ui.pdf })).toBeDisabled();
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(builders.pdf).not.toHaveBeenCalled();
  });

  it("makes the PDF while the pairs cannot be loaded, and lists its pair afterwards", async () => {
    student("free");
    server.failures[`GET ${COMPARISONS}`] = { status: 500 };
    await open(A);
    fireEvent.click(page.box(C));
    await settle();
    expect(server.requests(COMPARISONS, "GET").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: ui.pdf })).toBeEnabled();
    delete server.failures[`GET ${COMPARISONS}`];
    fireEvent.click(screen.getByRole("button", { name: ui.pdf }));
    await waitFor(() => expect(builders.pdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(says()).toContain(page.listed(1)));
  });

  it.each(["POST", "GET"] as const)("says when a %s fails, and can try again", async (method) => {
    student("free");
    server.failures[`${method} ${COMPARISONS}`] = method === "POST" ? { status: 500, detail: "Synthetic server text" } : {};
    await open(A, B);
    if (method === "POST") {
      await waitFor(() => expect(button()).not.toBeNull());
      fireEvent.click(button()!);
    }
    const alert = await within(page.panel()).findByRole("alert");
    expect(alert).toHaveTextContent(text.failed);
    expect(alert).not.toHaveTextContent("Synthetic server text");
    expect(page.articles()).toEqual([]);

    delete server.failures[`${method} ${COMPARISONS}`];
    fireEvent.click(within(alert).getByRole("button", { name: ui.tryAgain }));
    if (method === "GET") {
      await waitFor(() => expect(says()).toContain(page.left(5)));
      await settle();
      expect(posts(), "trying to load again counts nothing").toEqual([]);
    } else {
      await waitFor(() => expect(page.articles()).toHaveLength(2));
      expect(server.comparisons).toEqual([pair(A, B)]);
    }
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["signed out", "free"] as const)("does not count universities, %s", async (who) => {
    if (who === "free") student("free");
    await openSite("/compare?tab=universities", language);
    for (const [position, university] of UNIVERSITIES.slice(0, 2).entries()) {
      await waitFor(() => page.slotButton(position, ui.addUniversity));
      fireEvent.click(page.slotButton(position, ui.addUniversity));
      await screen.findByRole("dialog");
      await waitFor(() => page.choose(university));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    await settle();
    expect(page.articles()).toHaveLength(2);
    page.expectNothingCounted();
    expect(posts()).toEqual([]);
  });
});

describe.each(PAID)("the comparison with %s", (tier) => {
  it.each([false, true])("counts nothing (the list of pairs fails: %s)", async (isFailing) => {
    student(tier);
    server.comparisons = [...gone(4), pair(A, D)]; // from before the package
    if (isFailing) server.failures[`GET ${COMPARISONS}`] = { status: 500 };
    const page = site();
    await page.open(A, B);
    await waitFor(() => page.expectSelected(A, B));
    await page.pick(2, C);
    await settle();
    page.expectSelected(A, B, C);
    page.expectNothingCounted();
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: page.ui.pdf })).toBeEnabled();
    expect(posts()).toEqual([]);
  });
});

it("shows two programs without counting when the package starts, and asks again when it ends", async () => {
  student("free");
  const page = site();
  await page.open(A, B);
  await waitFor(() => expect(page.button()).not.toBeNull());
  await changePackage("application_prep");
  await waitFor(() => expect(page.articles()).toHaveLength(2));
  page.expectNothingCounted();
  await changePackage("free");
  await waitFor(() => expect(page.says()).toContain(page.left(5)));
  expect(page.articles()).toEqual([]);
  expect(posts()).toEqual([]);
});

it("forgets the pairs at sign-out, so the next student does not get them", async () => {
  student("free");
  server.comparisons = [pair(A, B)];
  const page = site();
  const copy = await page.open(A, B);
  await waitFor(() => page.expectSelected(A, B));
  expect(page.articles()).toHaveLength(2);

  await act(async () => signOut());
  expect(page.says()).not.toContain(page.listed(1));
  // Another student, with the same results and no pair.
  server.comparisons = [];
  server.account = savedResults();
  await visit("/login");
  await authenticate(copy, "login");
  await waitFor(() => expect(localStorage.getItem("access_token")).not.toBeNull());
  await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
  await visit("/compare");
  await waitFor(() => expect(page.slots()).toHaveLength(3));
  await page.pick(0, A);
  await page.pick(1, B);
  await waitFor(() => expect(page.says()).toContain(page.left(5)));
  expect(page.articles()).toEqual([]);
  expect(page.pairs()).toEqual([]);
});

describe("after a failure", () => {
  const page = site();
  const alert = () => within(page.panel()).findByRole("alert");
  const onPage = () => waitFor(() => expect(document.body, "the focus is lost").not.toHaveFocus());
  const pressWith = async (button: HTMLElement) => {
    button.focus();
    fireEvent.click(button);
    await settle();
  };

  it("\"Try again\" after loading failed counts nothing, also when the pairs were loaded before", async () => {
    student("free");
    await page.open(A, B);
    await waitFor(() => expect(page.button()).not.toBeNull());
    await page.backToResults();
    server.failures[`GET ${COMPARISONS}`] = { status: 500 };
    await page.openCompare({ press: false });
    await settle();
    delete server.failures[`GET ${COMPARISONS}`];
    // Showing the earlier pairs, and so no alert, is fine too.
    const shown = within(page.panel()).queryByRole("alert");
    if (shown) fireEvent.click(within(shown).getByRole("button", { name: page.ui.tryAgain }));
    await settle();
    expect(posts()).toEqual([]);
    expect(page.says()).toContain(page.left(5));
  });

  it("another pair starts with its own button, not with the failure of the one before", async () => {
    student("free");
    server.failures[`POST ${COMPARISONS}`] = { status: 500 };
    await page.open(A, B);
    await waitFor(() => expect(page.button()).not.toBeNull());
    fireEvent.click(page.button()!);
    await alert();
    fireEvent.click(page.slotButton(1, page.named("remove", B)));
    await page.pick(1, C);
    await settle();
    expect(within(page.panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(page.says()).toContain(page.left(5));
  });

  it("the focus stays on the page when the button fails, and when trying again works", async () => {
    student("free");
    server.failures[`GET ${COMPARISONS}`] = { status: 500 };
    await page.open(A, B);
    const shown = await alert();
    delete server.failures[`GET ${COMPARISONS}`];
    await pressWith(within(shown).getByRole("button", { name: page.ui.tryAgain }));
    await onPage();
    server.failures[`POST ${COMPARISONS}`] = { status: 500 };
    await pressWith(page.button()!);
    await alert();
    await onPage();
  });

  it("the focus stays on the page when another tab used the last one", async () => {
    student("free");
    server.comparisons = gone(4);
    await page.open(A, B);
    await waitFor(() => expect(page.button()).not.toBeNull());
    server.comparisons = gone(5);
    await pressWith(page.button()!);
    expect(page.says()).toContain(page.text.noneHere);
    await onPage();
  });
});

describe("when the package ends", () => {
  it("does not keep showing uncounted programs because the pairs cannot be loaded", async () => {
    student("application_prep");
    const page = site();
    await openResults();
    // The pairs arrive before the package.
    let answer!: () => void;
    const info = packageInfo("application_prep");
    server.replies[PACKAGE_INFO] = Object.assign(new Promise((resolve) => (answer = () => resolve(info))), info);
    await reload("/compare");
    await settle();
    await act(async () => answer());
    await waitFor(() => page.expectSelected());
    await page.pick(0, A);
    await page.pick(1, B);
    await waitFor(() => page.expectSelected(A, B));
    await settle();
    server.failures[`GET ${COMPARISONS}`] = { status: 500 };
    await changePackage("free");
    await settle();
    expect(page.articles()).toEqual([]);
  });

  it("compares two when the package cannot be loaded", async () => {
    student("application_prep");
    const page = site();
    await openResults();
    page.add(A, B, C);
    await page.openCompare();
    server.failures[PACKAGE_INFO] = { status: 500 };
    await changePackage("free");
    await waitFor(() => page.expectSelected(A, B));
  });
});

it("the button says that it is working, and an answer after another choice does not move the focus", async () => {
  student("free");
  const page = site();
  await page.open(A, B);
  await waitFor(() => expect(page.button()).not.toBeNull());
  let answer!: () => void;
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  server.replies[`POST ${COMPARISONS}`] = () => waiting.then(() => ({ limit: 5, pairs: [pair(A, B)] }));
  fireEvent.click(page.button()!);
  await waitFor(() => expect(within(page.panel()).getAllByRole("status").map(textOf)).toContain(page.ui.loadingResults));
  fireEvent.click(page.slotButton(1, page.named("remove", B)));
  const next = page.slotButton(1, page.ui.addProgram);
  await waitFor(() => expect(next).toHaveFocus());
  await act(async () => answer());
  await settle();
  expect(next).toHaveFocus();
});
