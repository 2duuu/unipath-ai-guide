/** "Compare programs" in the package menu of the page header (docs/decisions/0026-one-list-of-services.md). All services: Navbar.services.test.tsx. */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { PACKAGE_INFO, UI, address, openSite, packageInfo, server } from "@/test/quizResults";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";

const PACKAGES = [
  { tier: "free", features: ["basic_quiz", "comparison_export"] },
  { tier: "application_prep", features: ["basic_quiz", "comparison_export"] },
];

beforeEach(() => localStorage.setItem("access_token", "synthetic-access"));

async function openMenu(language: Language) {
  await openSite("/contact", language);
  const trigger = await waitFor(() => {
    const found = document.querySelector<HTMLElement>("nav [aria-haspopup=menu]");
    expect(found).not.toBeNull();
    return found!;
  });
  fireEvent.keyDown(trigger, { key: "Enter" });
  return screen.findAllByRole("menuitem");
}

describe.each(LANGUAGES)("the package menu in %s", (language) => {
  const ui = UI[language];

  it.each(PACKAGES)("has the comparison once, after the quiz, for the $tier package", async ({ tier, features }) => {
    server.replies[PACKAGE_INFO] = packageInfo(tier, features);
    const entries = await openMenu(language);
    expect(screen.getAllByRole("menuitem", { name: ui.comparePrograms })).toEqual([entries[1]]);
    fireEvent.click(entries[1]);
    await waitFor(() => expect(address()).toBe("/compare"));
  });

  it.each(PACKAGES)("has no entry of its own for the downloads for the $tier package", async ({ tier, features }) => {
    server.replies[PACKAGE_INFO] = packageInfo(tier, features);
    await openMenu(language);
    expect(screen.getByRole("menu")).not.toHaveTextContent(/PDF|Excel/);
  });

  it.each(PACKAGES)("has the link in the mobile menu for the $tier package", async ({ tier, features }) => {
    server.replies[PACKAGE_INFO] = packageInfo(tier, features);
    const copy = await openSite("/contact", language);
    const toggle = screen.getByRole("button", { name: copy.nav.toggleMenu });
    fireEvent.click(toggle);
    fireEvent.click(await screen.findByRole("link", { name: ui.comparePrograms }));
    await waitFor(() => expect(address()).toBe("/compare"));
    expect(screen.getByRole("button", { name: copy.nav.toggleMenu })).toHaveAttribute("aria-expanded", "false");
  });
});
