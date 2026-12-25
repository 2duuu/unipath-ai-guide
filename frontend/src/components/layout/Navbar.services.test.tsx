/**
 * The services in the package menu and in the mobile menu (docs/decisions/0026-one-list-of-services.md).
 * Everything is real except HTTP. What fits on the screen and the keyboard: e2e/services.spec.ts.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PACKAGE_INFO, expectPath, openSite, packageInfo, reload, server, textOf, type Copy } from "@/test/quizResults";
import {
  OLD_NAMES, SERVICES, TIERS, expectServices, expectSoonIsNotClickable, linkName, openMobileMenu, openPackageMenu, packageButton, packageName,
  student, type Tier,
} from "@/test/services";

const WITH_PAGE = SERVICES.filter(({ path }) => path !== null);
const linkNames = (language: Language, tier: Tier) => WITH_PAGE.map((service) => linkName(language, tier, service));
const toPackages = (copy: Copy, tier: Tier) => (tier === "free" ? copy.common.upgradeToPremium : copy.common.seeAllPackages);
/** What can be used in the package menu. */
const usable = (menu: HTMLElement) =>
  [...menu.querySelectorAll<HTMLElement>("a, button, [role=menuitem]")].filter((each) => each.getAttribute("aria-disabled") !== "true");
const mobileToggle = (copy: Copy) => screen.getByRole("button", { name: copy.nav.toggleMenu });

describe.each(LANGUAGES)("the services in %s", (language) => {
  describe.each(TIERS)("with the package %s", (tier) => {
    it("are in the package menu once each, in order and in the right state", async () => {
      student(tier);
      await openSite("/contact", language);
      expectServices(await openPackageMenu(), language, tier);
    });

    it("are alone in the package menu, between its heading and the link to the packages", async () => {
      student(tier);
      const copy = await openSite("/contact", language);
      expect(textOf(await packageButton())).toBe(packageName(language, tier));
      const menu = await openPackageMenu();
      const links = usable(menu);
      expect(links.map((link) => link.getAttribute("href"))).toEqual([...WITH_PAGE.map(({ path }) => path), "/packages"]);
      for (const [index, name] of [...linkNames(language, tier), toPackages(copy, tier)].entries()) expect(links[index]).toHaveAccessibleName(name);
      expect(textOf(menu).startsWith(copy.nav.packageBenefits)).toBe(true);
      expect(textOf(menu).endsWith(toPackages(copy, tier))).toBe(true);
      expect(menu.textContent).not.toMatch(OLD_NAMES);
    });

    it("are in the mobile menu once each, in order and in the right state, after the package", async () => {
      student(tier);
      const copy = await openSite("/contact", language);
      const menu = await openMobileMenu(copy);
      expectServices(menu, language, tier);
      const links = within(menu).getAllByRole("link");
      const own = links.findIndex((link) => textOf(link) === packageName(language, tier));
      expect(links[own]).toHaveAttribute("href", "/packages");
      expect(links.slice(own + 1).map((link) => link.getAttribute("href"))).toEqual(WITH_PAGE.map(({ path }) => path));
    });
  });

  it("that are coming soon do nothing when clicked, in both menus", async () => {
    student("guided_support");
    const copy = await openSite("/contact", language);
    const menu = await openPackageMenu();
    expectServices(menu, language, "guided_support");
    await expectSoonIsNotClickable(menu, language);
    await reload("/contact", language);
    const mobile = await openMobileMenu(copy);
    await expectSoonIsNotClickable(mobile, language);
    expect(mobileToggle(copy)).toHaveAttribute("aria-expanded", "true");
  });

  // Locked for the free package, available with the other one.
  describe.each(["free", "application_prep"] as const)("with the package %s", (tier) => {
    it.each(WITH_PAGE)("open the page of $id from both menus, which close", async (service) => {
      const name = linkName(language, tier, service);
      student(tier);
      await openSite("/contact", language);
      fireEvent.click(within(await openPackageMenu()).getByRole("menuitem", { name }));
      await expectPath(service.path!);
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

      const copy = await reload("/contact", language);
      fireEvent.click(within(await openMobileMenu(copy)).getByRole("link", { name }));
      await expectPath(service.path!);
      await waitFor(() => expect(mobileToggle(copy)).toHaveAttribute("aria-expanded", "false"));
    });
  });

  it.each([["an error of the server", { status: 500 }], ["no connection", {}]])("are those of the free package after %s", async (_case, failure) => {
    student("guided_support");
    server.failures[PACKAGE_INFO] = failure;
    const copy = await openSite("/contact", language);
    expect(textOf(await packageButton())).toBe(packageName(language, "free"));
    expectServices(await openPackageMenu(), language, "free");
    await reload("/contact", language);
    expectServices(await openMobileMenu(copy), language, "free");
  });

  it("change their state when the student gets another package", async () => {
    student("free");
    await openSite("/contact", language);
    await packageButton();
    server.replies[PACKAGE_INFO] = packageInfo("application_prep");
    act(() => void window.dispatchEvent(new CustomEvent("packageUpdated")));
    await waitFor(async () => expect(textOf(await packageButton())).toBe(packageName(language, "application_prep")));
    expectServices(await openPackageMenu(), language, "application_prep");
  });
});
