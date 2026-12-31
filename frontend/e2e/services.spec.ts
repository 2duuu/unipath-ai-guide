/**
 * The services in the package menu and in the mobile menu: what fits on the screen, and the keyboard alone, against the real API
 * (docs/decisions/0026-one-list-of-services.md, with 0028 for the training and 0036 for the cost calculator). Names, states and order: Navbar.services.test.tsx.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

const NAMES = {
  en: ["Quiz and results", "Compare programs", "Cost calculator", "AI chat", "My applications", "Documents", "CV and letter training", "Counselling"],
  ro: ["Test și rezultate", "Compară programe", "Calculator de costuri", "Chat cu AI", "Candidaturile mele", "Documente", "Antrenament pentru CV și scrisori", "Consiliere"],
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
    "Quiz and results", "Compare programs", "Cost calculator. Included in Choose Confidently", "My applications. Included in Prepare to Apply",
    "Documents. Included in Prepare to Apply",
    "CV and letter training. Included in Prepare to Apply", "Upgrade to Premium",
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
  for (const name of entries.slice(1, 4)) {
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
  for (const name of ["Quiz and results", "Compare programs", "Cost calculator", "My applications", "Documents", "CV and letter training"]) {
    await page.keyboard.press("Tab");
    await expect(header.getByRole("link", { name, exact: true })).toBeFocused();
    await expect(header.getByRole("link", { name, exact: true })).toBeInViewport({ ratio: 0.99 });
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/cv-and-letter-training$/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

/** The lowest contrast of visible text in this part against the first solid background behind it, with the text. */
const lowestContrast = (part: Locator) => part.evaluate((root) => {
  const rgba = (color: string) => { const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number); return [r, g, b, a]; };
  const light = (rgb: number[]) => rgb.slice(0, 3).map((each) => each / 255)
    .map((each) => (each <= 0.04045 ? each / 12.92 : ((each + 0.055) / 1.055) ** 2.4))
    .reduce((sum, each, index) => sum + each * [0.2126, 0.7152, 0.0722][index], 0);
  const found: { text: string; ratio: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent!.trim();
    let element: Element | null = walker.currentNode.parentElement!;
    if (!text || !element!.checkVisibility()) continue;
    const front = light(rgba(getComputedStyle(element!).color));
    while (element && rgba(getComputedStyle(element).backgroundColor)[3] < 1) element = element.parentElement;
    const back = element ? light(rgba(getComputedStyle(element).backgroundColor)) : 1;
    found.push({ text, ratio: Math.round(((Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05)) * 100) / 100 });
  }
  return found.sort((a, b) => a.ratio - b.ratio)[0];
});

test("a locked service can be read in the package menu, with and without the focus", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones have the mobile menu");
  await page.setViewportSize({ width: 1280, height: 720 });
  const header = await openSignedIn(page, "free");
  await header.locator("[aria-haspopup=menu]").focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: NAMES.en[0], exact: true })).toBeFocused();
  const contrast = async (name: string) => {
    await page.waitForTimeout(400); // the menu and the colours change with a short animation
    const { text, ratio } = await lowestContrast(menu.getByRole("menuitem").filter({ hasText: name }));
    expect.soft(ratio, `${name}: "${text}"`).toBeGreaterThanOrEqual(4.5);
  };
  // Not the services that are coming soon: here they are inactive entries, which WCAG 1.4.3 leaves out.
  await contrast("My applications");
  await page.keyboard.press("ArrowDown");
  // The menu moves the focus a moment after the key, and the next key starts from the entry with the focus.
  await expect(menu.getByRole("menuitem", { name: NAMES.en[1], exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: NAMES.en[2] })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "My applications" })).toBeFocused();
  await contrast("My applications");
});

test("what is coming soon can be read on the packages page and in the window", async ({ page }) => {
  await page.goto("/packages");
  const line = (part: Page | Locator) => part.getByRole("listitem").filter({ hasText: "Counselling" }).filter({ visible: true }).last();
  await line(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(700); // the cards appear with an animation
  const check = async (part: Page | Locator, where: string) => {
    const { text, ratio } = await lowestContrast(line(part));
    expect.soft(ratio, `${where}: "${text}"`).toBeGreaterThanOrEqual(4.5);
  };
  await check(page, "the card");
  await page.getByRole("button", { name: "View details" }).last().click();
  await page.waitForTimeout(400);
  await check(page.getByRole("dialog"), "the window");
});

for (const language of LANGUAGES) {
  for (const tier of TIERS) {
    test(`a tall phone shows all links of the menu without scrolling, in ${language}, ${tier}`, async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 839 });
      const header = await openSignedIn(page, tier, language);
      await header.getByRole("button", { name: TOGGLE[language], exact: true }).click();
      await page.waitForTimeout(400); // it opens with a short animation
      const links = header.getByRole("link").filter({ visible: true });
      // The logo, five pages, the quiz, the package and six services.
      await expect(links).toHaveCount(14);
      for (const link of await links.all()) await expect.soft(link).toBeInViewport({ ratio: 0.99 });
    });
  }

  for (const [where, path] of [["the packages page", "/packages"], ["the home page", "/"]]) {
    test(`the windows of the packages fit a phone, from ${where} in ${language}`, async ({ page }) => {
      await openSignedIn(page, "guided_support", language);
      for (const [width, height] of [[390, 844], [320, 480]]) {
        await page.setViewportSize({ width, height });
        await page.goto(path);
        const open = page.getByRole("button", { name: language === "en" ? "View details" : "Vezi detalii" });
        await expect(open).toHaveCount(3);
        for (const index of [0, 1, 2]) {
          await open.nth(index).click();
          const dialog = page.getByRole("dialog");
          await page.waitForTimeout(400); // it opens with a short animation
          await expect(dialog).toBeInViewport({ ratio: 0.99 });
          for (const button of await dialog.getByRole("button").all()) {
            await button.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest" }));
            await expect(button).toBeInViewport({ ratio: 0.99 });
          }
          const sideways = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
          expect.soft(sideways, `scrolls sideways, package ${index + 1} at ${width} px`).toBeLessThanOrEqual(0);
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
        }
      }
    });
  }
}
