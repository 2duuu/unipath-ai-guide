/**
 * Checkout: what a student gets or loses, and "Apply with Support", which cannot be confirmed
 * (docs/decisions/0026-one-list-of-services.md). Everything is real except HTTP. The contents of each package: Packages.services.test.tsx.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { settle } from "@/test/reminders";
import { PACKAGE_INFO, address, openSite, packageInfo, server, textOf } from "@/test/quizResults";
import {
  OLD_NAMES, OLD_PROMISES, SOON, contentsOf, expectNoCheckForSoon, linesOf, listsIn, openCheckout, packageName, readList, student, type Tier,
} from "@/test/services";

const TITLES = {
  en: { new: "New features you will get", lost: "Features you will lose" },
  ro: { new: "Funcționalități noi pe care le vei primi", lost: "Funcționalități pe care le vei pierde" },
};
const CHANGES: { from: Tier; to: Tier; kind: "new" | "lost"; between: Tier[] }[] = [
  { from: "free", to: "application_prep", kind: "new", between: ["application_prep"] },
  { from: "guided_support", to: "application_prep", kind: "lost", between: ["guided_support"] },
  { from: "guided_support", to: "free", kind: "lost", between: ["application_prep", "guided_support"] },
  { from: "application_prep", to: "free", kind: "lost", between: ["application_prep"] },
];
const claims = () => server.fetched.filter((url) => url.endsWith("/claim-package"));
/** The buttons and links of the page itself that can be used. */
const usable = () => [...screen.queryAllByRole<HTMLButtonElement>("button"), ...screen.queryAllByRole<HTMLElement>("link")]
  .filter((each) => !each.closest("nav, footer") && !(each as HTMLButtonElement).disabled);

describe.each(LANGUAGES)("checkout in %s", (language) => {
  it.each(CHANGES)("lists the lines between the packages from $from to $to", async ({ from, to, kind, between }) => {
    student(from);
    await openCheckout(language, to, from);
    const changed = between.flatMap((tier) => linesOf(language, tier));
    const lists = listsIn(document.body);
    expect(lists.map((list) => readList(language, list))).toEqual(expect.arrayContaining([changed, contentsOf(language, to)]));
    expect(lists, "no other list").toHaveLength(2);

    // The list belongs to its heading, and the other heading is not there.
    let part = screen.getByRole("heading", { name: TITLES[language][kind] }).parentElement!;
    while (listsIn(part).length === 0) part = part.parentElement!;
    expect(listsIn(part).map((list) => readList(language, list))).toEqual([changed]);
    expect(screen.queryByText(TITLES[language][kind === "new" ? "lost" : "new"])).toBeNull();
    if (kind === "new") expectNoCheckForSoon(language, listsIn(part)[0]);
  });

  it.each(CHANGES)("uses one name for each package from $from to $to", async ({ from, to }) => {
    student(from);
    const copy = await openCheckout(language, to, from);
    const page = textOf(document.body);
    expect.soft(page).toContain(packageName(language, from));
    expect.soft(page).toContain(packageName(language, to));
    expect.soft(page).not.toMatch(OLD_NAMES);
    expect.soft(page).not.toMatch(OLD_PROMISES[language]);
    // The window that asks to confirm has the name too.
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^(${copy.checkout.confirmUpgrade}|${copy.checkout.confirmDowngrade})$`) }));
    const dialog = textOf(await screen.findByRole("dialog"));
    expect.soft(dialog).toContain(packageName(language, to));
    expect.soft(dialog).not.toMatch(OLD_NAMES);
  });

  it("goes through the three packages with \"See the next package\"", async () => {
    student("free");
    const copy = await openCheckout(language, "free", "free");
    for (const next of ["application_prep", "guided_support", "free"] as const) {
      fireEvent.click(await screen.findByRole("button", { name: copy.checkout.nextPackage }));
      await waitFor(() => expect(address()).toBe(`/packages/checkout?package=${next}&from=free`));
      await settle();
      expect(textOf(document.body)).toContain(packageName(language, next));
    }
  });

  describe("for Apply with Support", () => {
    const ADDRESSES = ["", "&from=free", "&from=application_prep", "&from=guided_support", "&from=unknown"];
    const expectNoWayToConfirm = async (address: string) => {
      const copy = await openSite(address, language);
      await screen.findByText(copy.checkout.total);
      const names = () => usable().map((each) => textOf(each));
      const allowed = [copy.checkout.backToPackages, copy.checkout.nextPackage];
      expect(names().filter((name) => !allowed.includes(name)), "before the package is known").toEqual([]);
      await settle();
      expect(names().filter((name) => !allowed.includes(name))).toEqual([]);
      // It says so beside the list too, where "Counselling" is coming soon.
      const text = textOf(document.body);
      const inLists = listsIn(document.body).map(textOf).join(" ");
      const count = (where: string) => where.toLowerCase().split(SOON[language].toLowerCase()).length - 1;
      expect(count(text)).toBeGreaterThan(count(inLists));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(claims()).toEqual([]);
    };

    it.each(ADDRESSES)("has no way to confirm for a free student who types the address with %j", async (from) => {
      student("free");
      await expectNoWayToConfirm(`/packages/checkout?package=guided_support${from}`);
    });

    it.each(["signed out", "with a package that cannot be loaded", "with application_prep"])("has no way to confirm %s", async (who) => {
      if (who !== "signed out") student("application_prep");
      if (who.includes("cannot")) server.failures[PACKAGE_INFO] = { status: 500 };
      await expectNoWayToConfirm("/packages/checkout?package=guided_support&from=application_prep");
    });

    /** A student with Prepare to Apply goes from its checkout to the one for the free package. */
    const leaveIt = async () => {
      student("application_prep");
      const copy = await openSite("/packages/checkout?package=guided_support&from=application_prep", language);
      await settle(); // the package is known
      fireEvent.click(await screen.findByRole("button", { name: copy.checkout.nextPackage }));
      await waitFor(() => expect(address()).toBe("/packages/checkout?package=free&from=application_prep"));
      return copy;
    };
    const goBack = async () => {
      window.history.back();
      await waitFor(() => expect(address()).toBe("/packages/checkout?package=guided_support&from=application_prep"));
      await settle();
    };

    it("cannot be confirmed in a window that was open for another package when the student went back", async () => {
      const copy = await leaveIt();
      fireEvent.click(await screen.findByRole("button", { name: copy.checkout.confirmDowngrade }));
      await screen.findByRole("dialog");
      await goBack();
      expect(screen.queryByRole("button", { name: copy.checkout.confirmPayment })).toBeNull();
      expect(claims()).toEqual([]);
    });

    it("is not named as the student's new package after another one was confirmed and the student went back", async () => {
      const copy = await leaveIt();
      server.replies["/api/user/claim-package"] = { message: "Synthetic", package_tier: "free", package_name: "Free" };
      fireEvent.click(await screen.findByRole("button", { name: copy.checkout.confirmDowngrade }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: copy.checkout.confirmPayment }));
      await goBack();
      await waitFor(() => expect(claims()).toHaveLength(1), { timeout: 4000 });
      await settle();
      for (const dialog of screen.queryAllByRole("dialog")) expect(textOf(dialog)).not.toContain("Apply with Support");
    });

    it("is offered to nobody while the package loads, and is the student's own when it has", async () => {
      student("guided_support");
      let answer = (_: unknown) => {};
      server.replies[PACKAGE_INFO] = new Promise((resolve) => { answer = resolve; });
      const copy = await openSite("/packages/checkout?package=guided_support", language);
      await screen.findByText(copy.checkout.total);
      expect(usable().map((each) => textOf(each))).toEqual([copy.checkout.backToPackages, copy.checkout.nextPackage]);
      answer(packageInfo("guided_support"));
      expect(await screen.findByText(copy.checkout.activeNotice)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: SOON[language] })).toBeNull();
    });

    // Regression guard: this passes before the change too.
    it("says to a student who has it that it is theirs", async () => {
      student("guided_support");
      const copy = await openCheckout(language, "guided_support", "free");
      expect(await screen.findByText(copy.checkout.activeNotice)).toBeInTheDocument();
      expect(usable().map((each) => textOf(each))).toEqual([copy.checkout.backToPackages, copy.checkout.nextPackage]);
    });
  });
});
