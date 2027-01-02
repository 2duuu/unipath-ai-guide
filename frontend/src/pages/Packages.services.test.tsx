/**
 * What each package includes is the same in every place, and "Apply with Support" cannot be chosen
 * (docs/decisions/0026-one-list-of-services.md, 0040-two-packages.md). The homepage has no packages any more (0039). Everything is real except HTTP. Checkout: PackageCheckout.services.test.tsx.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { dictionaries } from "@/i18n";
import servicesText from "@/test/servicesText.json";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PACKAGE_INFO, address, openSite, server, textOf, type Copy } from "@/test/quizResults";
import { lookText } from "@/test/look";
import {
  OLD_NAMES, OLD_PROMISES, PAID, PLACES, PRICES, SERVICE_NAMES, SOON, TIERS, cardOf, contentsOf, expectNoCheckForSoon, linesOf, listsIn, openAccountPackage, openWindow, packageName, readList,
  student, type Tier,
} from "@/test/services";

const isDisabled = (button: HTMLElement) => (button as HTMLButtonElement).disabled;
const nameOf = (element: HTMLElement) => element.getAttribute("aria-label") ?? textOf(element);
const controls = (root: HTMLElement) => [...within(root).queryAllByRole("button"), ...within(root).queryAllByRole("link")];
const usable = (root: HTMLElement) => controls(root).filter((each) => !isDisabled(each)).map(nameOf);
const disabled = (root: HTMLElement) => controls(root).filter(isDisabled).map(nameOf);

describe.each(LANGUAGES)("what a package includes in %s", (language) => {
  describe.each(PLACES)("on $place", ({ tiers, open }) => {
    it.each(tiers)("is what the list has for %s, and nothing else", async (tier) => {
      const root = await open(language, tier);
      const lists = listsIn(root);
      expect(lists.map((list) => readList(language, list))).toEqual([contentsOf(language, tier)]);
      expectNoCheckForSoon(language, lists[0]);
    });

    it.each(tiers)("has one name and no old promise for %s", async (tier) => {
      const root = await open(language, tier);
      expect.soft(textOf(root)).not.toMatch(OLD_NAMES);
      expect.soft(textOf(root)).not.toMatch(OLD_PROMISES[language]);
      expect.soft(root.textContent, "the price").toContain(tier === "free" ? packageName(language, tier) : PRICES[tier]);
    });
  });

  it.each(["application_prep", "guided_support"] as const)("says the same about the services of %s in every place", async (tier) => {
    const texts: Record<string, string[]> = {};
    for (const { place, open } of PLACES) {
      cleanup();
      const lists = listsIn(await open(language, tier));
      expect(lists, place).toHaveLength(1);
      texts[place] = within(lists[0]).getAllByRole("listitem").map(textOf);
    }
    for (const [place, lines] of Object.entries(texts)) expect(lines, place).toEqual(texts[PLACES[0].place]);
    // All three parts of the training work now (0034).
    const training = texts[PLACES[0].place].filter((line) => line.startsWith(SERVICE_NAMES[language].cv_letters));
    if (tier === "application_prep") expect(training).toEqual([expect.not.stringMatching(new RegExp(SOON[language], "iu"))]);
    if (tier === "application_prep") {
      expect(training[0]).toContain({
        en: "Your CV, your motivation letters and your recommendation letters, step by step.",
        ro: "CV-ul, scrisorile de motivație și scrisorile de recomandare, pas cu pas.",
      }[language]);
    }
  });

  it("keeps the note about the student's own writing", async () => {
    const { notes } = lookText(language);
    const { open } = PLACES.find(({ place }) => place === "the details window")!;
    expect(textOf(await open(language, "application_prep"))).toContain(notes.application_prep);
  });

  it("promises nothing else in the window that asks before going back to the free package", async () => {
    await openAccountPackage(language, "application_prep");
    const copy = dictionaries[language];
    fireEvent.click(screen.getByRole("button", { name: copy.account.cancelPremium }));
    const dialog = textOf(await waitFor(() => screen.queryByRole("alertdialog") ?? screen.getByRole("dialog")));
    expect.soft(dialog).not.toMatch(OLD_NAMES);
    expect.soft(dialog).not.toMatch(OLD_PROMISES[language]);
  });

  it.each(PAID)("lists what checkout lists as lost in the window that asks before leaving %s for the free package", async (tier) => {
    await openAccountPackage(language, tier);
    fireEvent.click(screen.getByRole("button", { name: dictionaries[language].account.cancelPremium }));
    const lists = listsIn(await screen.findByRole("dialog"));
    const lost = PAID.slice(0, PAID.indexOf(tier) + 1).flatMap((each) => linesOf(language, each));
    // The window has the names and what is coming soon; what a service does is on the page behind it.
    const short = (lines: typeof lost) => lines.map(({ name, soon }) => ({ name, soon }));
    expect(lists.map((list) => short(readList(language, list)))).toEqual([short(lost)]);
  });

  it("says on the comparison's line what it does, in every place for the free package", async () => {
    for (const { tiers, open } of PLACES.filter(({ tiers }) => tiers.includes("free"))) {
      expect(tiers).toContain("free");
      cleanup();
      const [list] = listsIn(await open(language, "free"));
      const [line, ...others] = within(list).getAllByRole("listitem").map(textOf).filter((each) => each.startsWith(SERVICE_NAMES[language].compare));
      expect(others).toEqual([]);
      expect(line).toContain(servicesText[language].compareDoes);
    }
  });

  // Regression guard: this passes before the change too.
  it.each(["Decision & Clarity", "Choose Confidently"])("leaves the name \"%s\" on an earlier invoice as it is", async (name) => {
    student("free");
    server.replies["/api/user/invoices"] = { invoices: [{
      id: "INV-1", invoice_number: "INV-1", date: "2026-01-02T03:04:05", package: name, package_tier: "decision_clarity",
      amount: 36.3, currency: "EUR", status: "paid",
    }] };
    const copy = await openSite("/account", language);
    fireEvent.click(await screen.findByRole("button", { name: copy.account.sidebar.payments }));
    expect(await screen.findByText(name)).toBeInTheDocument();
  });
});

describe.each(LANGUAGES)("Apply with Support in %s", (language) => {
  const VISITORS: { visitor: string; arrive: () => void }[] = [
    { visitor: "a signed-out visitor", arrive: () => {} },
    ...TIERS.slice(0, 2).map((tier) => ({ visitor: `a student with ${tier}`, arrive: () => student(tier) })),
    { visitor: "a student whose package is still loading", arrive: () => {
      student("free");
      server.replies[PACKAGE_INFO] = new Promise(() => {});
    } },
    { visitor: "a student whose package cannot be loaded", arrive: () => {
      student("free");
      server.failures[PACKAGE_INFO] = { status: 500 };
    } },
  ];
  const expectNotOffered = (root: HTMLElement, others: string[]) => {
    expect.soft(root.textContent).toContain(PRICES.guided_support);
    expect.soft(disabled(root)).toEqual([SOON[language]]);
    expect.soft(usable(root).filter((name) => !others.includes(name))).toEqual([]);
  };

  it.each(VISITORS)("cannot be chosen on the packages page by $visitor", async ({ arrive }) => {
    arrive();
    const copy = await openSite("/packages", language);
    const card = await cardOf(language, "guided_support");
    const { view } = copy.packages.details;
    expectNotOffered(card, [view]);
    expectNotOffered(await openWindow(card, view), [copy.common.close]);
  });

  // Regression guard: the other one stays as it is.
  it("does not close Prepare to Apply, which can still be chosen", async () => {
    const tier = "application_prep";
    student("free");
    const copy = await openSite("/packages", language);
    const card = await cardOf(language, tier);
    await waitFor(() => expect(usable(card)).toEqual([copy.packages.claim.upgrade, copy.packages.details.view]));
    const dialog = await openWindow(card, copy.packages.details.view);
    expect(disabled(dialog)).toEqual([]);
    fireEvent.click(within(dialog).getAllByRole("button", { name: copy.common.close })[0]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(within(card).getByRole("button", { name: copy.packages.claim.upgrade }));
    await waitFor(() => expect(address()).toBe(`/packages/checkout?package=${tier}&from=free`));
  });

  describe("for a student who already has it", () => {
    const claims = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/claim-package")).map(([, init]) => JSON.parse(String(init!.body)));
    const card = async (copy: Copy, tier: Tier) => {
      const found = await cardOf(language, tier);
      await waitFor(() => expect(controls(found).map(nameOf)).toContain(tier === "guided_support" ? copy.packages.claim.currentPackage : copy.packages.claim.downgrade));
      return found;
    };

    it("is still their package", async () => {
      await openAccountPackage(language, "guided_support");
      cleanup();
      const copy = await openSite("/packages", language);
      const own = await card(copy, "guided_support");
      expect(disabled(own)).toEqual([copy.packages.claim.currentPackage]);
      expect(textOf(own)).toContain("Apply with Support");
      expect(claims()).toEqual([]);
    });

    it("is theirs in the window on the packages page too", async () => {
      student("guided_support");
      const copy = await openSite("/packages", language);
      const dialog = await openWindow(await cardOf(language, "guided_support"), copy.packages.details.view);
      await waitFor(() => expect(disabled(dialog)).toEqual([copy.packages.claim.currentPackage]));
      expect(new Set(usable(dialog))).toEqual(new Set([copy.common.close]));
    });

    it("can be left for a lower package", async () => {
      student("guided_support");
      server.replies["/api/user/claim-package"] = { message: "Synthetic", package_tier: "application_prep", package_name: "Prepare to Apply" };
      const copy = await openSite("/packages", language);
      fireEvent.click(within(await card(copy, "application_prep")).getByRole("button", { name: copy.packages.claim.downgrade }));
      await waitFor(() => expect(address()).toBe("/packages/checkout?package=application_prep&from=guided_support"));
      fireEvent.click(await screen.findByRole("button", { name: copy.checkout.confirmDowngrade }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: copy.checkout.confirmPayment }));
      await waitFor(() => expect(claims()).toEqual([{ package_tier: "application_prep" }]), { timeout: 4000 });
    });
  });
});

describe.each(LANGUAGES)("the packages page in %s", (language) => {
  const { descriptions, startQuiz } = servicesText[language];
  /** The names of the button or link that chooses this package. Whether the card of Free has "View details" too is open. */
  const choices = (card: HTMLElement, copy: Copy) => controls(card).map(nameOf).filter((name) => name !== copy.packages.details.view);

  it("has three cards in order, each with its price and its short description, and none is called popular", async () => {
    await openSite("/packages", language);
    const names = TIERS.map((tier) => packageName(language, tier));
    for (const tier of TIERS) {
      const card = await cardOf(language, tier);
      expect.soft(card.textContent, tier).toMatch(new RegExp(`€${PRICES[tier]}(?![\\d.,])`));
      expect.soft(textOf(card), tier).toContain(descriptions[tier]);
    }
    const headings = screen.getAllByRole("heading").filter((each) => !each.closest("nav, footer")).map(textOf);
    expect(headings.filter((each) => names.includes(each))).toEqual(names);
    expect(screen.queryAllByRole("button", { name: dictionaries[language].packages.details.view }).length).toBeLessThanOrEqual(3);
    expect(textOf(document.body)).not.toMatch(/\bpopular(?!\p{L})|Choose Confidently/iu);
  });

  it("sends a signed-out student from the card of Free to the quiz, and from Prepare to Apply to the sign-in", async () => {
    const copy = await openSite("/packages", language);
    expect(choices(await cardOf(language, "application_prep"), copy)).toEqual([copy.packagesPage.logInToGet]);
    const free = await cardOf(language, "free");
    expect(choices(free, copy)).toEqual([startQuiz]);
    const start = controls(free).find((each) => nameOf(each) === startQuiz)!;
    if (start.matches("a")) expect(start).toHaveAttribute("href", "/quiz"); // a link may load the page, which jsdom cannot
    else {
      fireEvent.click(start);
      await waitFor(() => expect(address()).toBe("/quiz"));
    }
  });

  it("says to a free student that Free is the current package", async () => {
    student("free");
    const copy = await openSite("/packages", language);
    const free = await cardOf(language, "free");
    await waitFor(() => expect(choices(free, copy)).toEqual([copy.packages.claim.currentPackage]));
    expect(disabled(free)).toEqual([copy.packages.claim.currentPackage]);
    expect(choices(await cardOf(language, "application_prep"), copy)).toEqual([copy.packages.claim.upgrade]);
  });

  it.each(PAID)("lets a student with %s go back to Free through checkout", async (tier) => {
    student(tier);
    const copy = await openSite("/packages", language);
    const free = await cardOf(language, "free");
    await waitFor(() => expect(choices(free, copy)).toEqual([copy.packages.claim.downgrade]));
    fireEvent.click(within(free).getByRole("button", { name: copy.packages.claim.downgrade }));
    await waitFor(() => expect(address()).toBe(`/packages/checkout?package=free&from=${tier}`));
  });
});

/** Also in places that no test opens. Only an old invoice has the name, and that comes from the server. */
it("the code of the site does not have the name or the code of the package that is gone", () => {
  const source = path.resolve(__dirname, "..");
  const files = readdirSync(source, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx?|json)$/.test(file) && !/\.test\.tsx?$/.test(file) && !/^test[\\/]/.test(file));
  expect(files.length).toBeGreaterThan(50);
  const found = files.filter((file) => /Choose Confidently|decision_clarity/i.test(readFileSync(path.join(source, file), "utf8")));
  expect(found).toEqual([]);
});

// What does not exist yet is not sold: it says "coming soon" to every student (0040).
it.each(LANGUAGES)("has no lock on the PDF report and AI compatibility for a free student, in %s", async (language) => {
  const said = vi.spyOn(window, "alert").mockImplementation(() => {});
  student("free");
  const copy = await openSite("/universities", language);
  const buttons = await screen.findAllByRole("button", { name: copy.universities.aiCompatibility });
  expect(buttons[0].querySelector(".lucide-lock")).toBeNull();
  fireEvent.click(buttons[0]);
  expect(said).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body.textContent).not.toMatch(/premium/i);
  said.mockRestore();
});
