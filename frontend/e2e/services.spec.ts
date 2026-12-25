/**
 * The services in the package menu and in the mobile menu: what fits on the screen, and the keyboard alone, against the real API
 * (docs/decisions/0026-one-list-of-services.md). Names, states and order: Navbar.services.test.tsx.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const NAMES = {
  en: ["Quiz and results", "Compare programs", "Cost calculator", "AI chat", "My applications", "Documents", "CV and letters", "Counselling"],
  ro: ["Test și rezultate", "Compară programe", "Calculator de costuri", "Chat cu AI", "Candidaturile mele", "Documente", "CV și scrisori", "Consiliere"],
};
const TOGGLE = { en: "Toggle navigation menu", ro: "Deschide sau închide meniul de navigare" };
const LANGUAGES = ["en", "ro"] as const;
// Most services locked, and all available.
const TIERS = ["free", "guided_support"] as const;
type Language = (typeof LANGUAGES)[number];

async function openSignedIn(page: Page, tier: string, language: Language = "en") {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const send = async (path: string, data: object, token?: string) => {
    const response = await page.request.post(path, { data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
    return response.json();
  };
  const { access_token: token } = await send("/api/auth/register", { username, email: `${username}@example.com`, password: "synthetic-pass-1" });
  if (tier !== "free") await send("/api/user/claim-package", { package_tier: tier }, token);
  await page.addInitScript(([value, code]) => {
    localStorage.setItem("access_token", value);
    localStorage.setItem("unihub.language", code);
  }, [token, language]);
  await page.goto("/contact");
  const header = page.getByRole("navigation").first();
  await expect(header.locator("[aria-haspopup=menu]")).toHaveCount(1); // the package is known
  await page.evaluate(() => document.fonts.ready);
  return header;
}
const nameIn = (menu: Locator, name: string) => menu.getByText(name).filter({ visible: true }).first();
/** Elements in the menu, and the menu itself, whose content does not fit in this direction. */
const overflowing = (menu: Locator, direction: "Width" | "Height") => menu.evaluate((root, size) =>
  [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]
    // Text that only a screen reader gets is one pixel large.
    .filter((each) => each[`client${size}`] > 1 && each[`scroll${size}`] > each[`client${size}`] + 1)
    .map((each) => `${each.tagName} "${each.textContent!.slice(0, 40)}"`), direction);

for (const language of LANGUAGES) {
  for (const tier of TIERS) {
    test(`the package menu fits in a window 720 px high, in ${language}, ${tier}`, async ({ page, isMobile }) => {
      test.skip(isMobile, "phones have the mobile menu");
      await page.setViewportSize({ width: 1280, height: 720 });
      const header = await openSignedIn(page, tier, language);
      await header.locator("[aria-haspopup=menu]").click();
      const menu = page.getByRole("menu");
      await expect(nameIn(menu, NAMES[language][0])).toBeVisible();
      await page.waitForTimeout(400); // it opens with a short animation
      for (const name of NAMES[language]) await expect.soft(nameIn(menu, name), name).toBeInViewport({ ratio: 1 });
      await expect.soft(menu.locator("a[href='/packages']"), "the link to the packages").toBeInViewport({ ratio: 1 });
      await expect.soft(menu).toBeInViewport({ ratio: 1 });
      expect.soft(await overflowing(menu, "Height"), "scrolls or is cut off").toEqual([]);
      expect.soft(await overflowing(menu, "Width"), "is cut off sideways").toEqual([]);
    });

    test(`the mobile menu does not overflow sideways at 320 px, in ${language}, ${tier}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const header = await openSignedIn(page, tier, language);
      await header.getByRole("button", { name: TOGGLE[language], exact: true }).click();
      await page.waitForTimeout(400); // it opens with a short animation
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      expect.soft(await overflowing(header, "Width")).toEqual([]);
      for (const name of NAMES[language]) {
        const entry = nameIn(header, name);
        await expect(entry, name).toBeVisible();
        await entry.scrollIntoViewIfNeeded();
        await expect.soft(entry, name).toBeInViewport({ ratio: 0.99 });
        const { x, width } = (await entry.boundingBox())!;
        expect.soft(x, name).toBeGreaterThanOrEqual(0);
        expect.soft(x + width, name).toBeLessThanOrEqual(320);
      }
    });
  }
}

test("the package menu works with the keyboard alone and skips what is coming soon", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones have the mobile menu");
  await page.setViewportSize({ width: 1280, height: 720 });
  const header = await openSignedIn(page, "free");
  const button = header.locator("[aria-haspopup=menu]");
  const menu = page.getByRole("menu");
  const entries = [
    "Quiz and results", "Compare programs", "My applications. Included in Prepare to Apply", "Documents. Included in Prepare to Apply", "Upgrade to Premium",
  ];
  const entry = (name: string) => menu.getByRole("menuitem", { name, exact: true });

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(entry(entries[0])).toBeFocused();
  for (const name of entries.slice(1)) {
    await page.keyboard.press("ArrowDown");
    await expect(entry(name)).toBeFocused();
  }
  for (const name of entries.slice(0, -1).reverse()) {
    await page.keyboard.press("ArrowUp");
    await expect(entry(name)).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();

  // A locked service opens its page, which says what it does.
  await page.keyboard.press("Enter");
  await expect(entry(entries[0])).toBeFocused();
  for (const name of entries.slice(1, 3)) {
    await page.keyboard.press("ArrowDown");
    await expect(entry(name)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/applications$/);
  await expect(page.getByRole("heading", { level: 1, name: "My applications" })).toBeVisible();
});

test("the services in the mobile menu are one stop each for the keyboard, without what is coming soon", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const header = await openSignedIn(page, "application_prep");
  const toggle = header.getByRole("button", { name: TOGGLE.en, exact: true });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await header.getByRole("link", { name: "Prepare to Apply", exact: true }).focus();
  for (const name of ["Quiz and results", "Compare programs", "My applications", "Documents"]) {
    await page.keyboard.press("Tab");
    await expect(header.getByRole("link", { name, exact: true })).toBeFocused();
    await expect(header.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 0.99 });
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/documents$/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
