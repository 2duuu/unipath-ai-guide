/** "Compare programs" in the package menu of the page header (docs/contracts.md, "Package menu"). */
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { PACKAGE_INFO, UI, address, openSite, packageInfo, server } from "@/test/quizResults";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";

const PACKAGES = [
  { tier: "free", features: ["basic_quiz"], exportOpens: "/packages" },
  { tier: "decision_clarity", features: ["basic_quiz", "comparison_export"], exportOpens: "/compare" },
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

  it.each(PACKAGES)("starts with the comparison for the $tier package", async ({ tier, features }) => {
    server.replies[PACKAGE_INFO] = packageInfo(tier, features);
    const [first] = await openMenu(language);
    expect(first).toHaveAccessibleName(ui.comparePrograms);
    fireEvent.click(first);
    await waitFor(() => expect(address()).toBe("/compare"));
  });

  it.each(PACKAGES)("opens $exportOpens from the downloads entry for the $tier package", async ({ tier, features, exportOpens }) => {
    server.replies[PACKAGE_INFO] = packageInfo(tier, features);
    await openMenu(language);
    fireEvent.click(screen.getByRole("menuitem", { name: ui.exportFeature }));
    await waitFor(() => expect(address()).toBe(exportOpens));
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
