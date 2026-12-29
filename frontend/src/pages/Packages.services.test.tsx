/**
 * What each package includes is the same in every place, and "Apply with Support" cannot be chosen
 * (docs/decisions/0026-one-list-of-services.md). Everything is real except HTTP. Checkout: PackageCheckout.services.test.tsx.
 */
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { dictionaries } from "@/i18n";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PACKAGE_INFO, address, openSite, server, textOf, type Copy } from "@/test/quizResults";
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

  it("keeps the notes about admission and about the student's own writing", async () => {
    const [admission, writing] = {
      en: [/never predicts/i, /written by the student|students? writes?|you write/i],
      ro: [/nu prezice niciodată/iu, /scrise de elev|elev\S* (își )?scri|le scrii/iu],
    }[language];
    const { open } = PLACES.find(({ place }) => place === "the window on the home page")!;
    expect(textOf(await open(language, "decision_clarity"))).toMatch(admission);
    cleanup();
    expect(textOf(await open(language, "application_prep"))).toMatch(writing);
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

  it.each(["/packages", "/"])("has a card for each package but none for the free one on %s", async (path) => {
    const copy = await openSite(path, language);
    for (const tier of PAID) {
      const buttons = usable(await cardOf(language, tier));
      if (path === "/") expect(buttons, "the choice is in the window").toEqual([copy.pricing.viewDetails]);
    }
    expect(screen.queryAllByRole("heading", { name: packageName(language, "free") })).toEqual([]);
  });

  // Regression guard: this passes before the change too.
  it("leaves the name on an earlier invoice as it is", async () => {
    student("decision_clarity");
    server.replies["/api/user/invoices"] = { invoices: [{
      id: "INV-1", invoice_number: "INV-1", date: "2026-01-02T03:04:05", package: "Decision & Clarity", package_tier: "decision_clarity",
      amount: 36.3, currency: "EUR", status: "paid",
    }] };
    const copy = await openSite("/account", language);
    fireEvent.click(await screen.findByRole("button", { name: copy.account.sidebar.payments }));
    expect(await screen.findByText("Decision & Clarity")).toBeInTheDocument();
  });
});

describe.each(LANGUAGES)("Apply with Support in %s", (language) => {
  const VISITORS: { visitor: string; arrive: () => void }[] = [
    { visitor: "a signed-out visitor", arrive: () => {} },
    ...TIERS.slice(0, 3).map((tier) => ({ visitor: `a student with ${tier}`, arrive: () => student(tier) })),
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

  it.each(VISITORS)("cannot be chosen on the home page by $visitor", async ({ arrive }) => {
    arrive();
    const copy = await openSite("/", language);
    const card = await cardOf(language, "guided_support");
    const { viewDetails } = copy.pricing;
    expect(usable(card)).toEqual([viewDetails]);
    expectNotOffered(await openWindow(card, viewDetails), [copy.common.close]);
  });

  // Regression guard: the other two stay as they are.
  it.each(["decision_clarity", "application_prep"] as const)("does not close %s, which can still be chosen", async (tier) => {
    student("free");
    const copy = await openSite("/packages", language);
    const card = await cardOf(language, tier);
    await waitFor(() => expect(usable(card)).toEqual([copy.packages.claim.upgrade, copy.packages.details.view]));
    fireEvent.click(within(card).getByRole("button", { name: copy.packages.claim.upgrade }));
    await waitFor(() => expect(address()).toBe(`/packages/checkout?package=${tier}&from=free`));
    cleanup();
    await openSite("/", language);
    const home = await openWindow(await cardOf(language, tier), copy.pricing.viewDetails);
    expect(disabled(home)).toEqual([]);
    expect(usable(home).filter((name) => name !== copy.common.close)).toHaveLength(1);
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

    it.each(["/packages", "/"])("is theirs in the window on %s too", async (path) => {
      student("guided_support");
      const copy = await openSite(path, language);
      const name = path === "/" ? copy.pricing.viewDetails : copy.packages.details.view;
      const dialog = await openWindow(await cardOf(language, "guided_support"), name);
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
