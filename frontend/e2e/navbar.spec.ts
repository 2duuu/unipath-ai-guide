/**
 * The header at every width and the profile panel with the keyboard alone, against the real API
 * (docs/decisions/0025-navbar-order-and-profile-panel.md). The order and the names are in Navbar.profile.test.tsx.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import all from "../src/test/applicationsText.json" with { type: "json" };

const WIDTHS = [320, 390, 768, 800, 1023, 1024, 1279, 1280, 1440];
const TOGGLE = { en: "Toggle navigation menu", ro: "Deschide sau închide meniul de navigare" };
const PROFILE = { en: "My profile", ro: "Profilul meu" };
const EXAM = "Synthetic exam";

/** A new account with this package and, if the package allows it, an overdue date, signed in on every page of this test. Returns its username of 25 characters. */
async function signIn(page: Page, tier: string) {
  // Without digits, because the button shows it beside the number of dates.
  const unique = `${Date.now()}${Math.floor(Math.random() * 100)}`.replace(/\d/g, (digit) => "abcdefghij"[Number(digit)]);
  const username = `synthetic_${unique}`.padEnd(25, "m").slice(0, 25);
  const send = async (path: string, data: object, token?: string) => {
    const response = await page.request.post(path, { data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
    return response.json();
  };
  const { access_token: token } = await send("/api/auth/register", { username, email: `${username}@example.com`, password: "synthetic-pass-1" });
  if (tier !== "free") {
    await send("/api/user/claim-package", { package_tier: tier }, token);
    await send("/api/application-dates", { title: EXAM, date: "2026-01-10" }, token);
  }
  await page.addInitScript((value) => localStorage.setItem("access_token", value), token);
  return username;
}

/** What is wrong with how the links and buttons in the header look now, and which ones are visible, from left to right or top to bottom. */
const look = (page: Page, username: string) => page.evaluate((shortened) => {
  const header = document.querySelector("nav")!;
  const problems: string[] = [];
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width) problems.push(`the page is ${document.documentElement.scrollWidth} wide`);
  const visible = Array.from(header.querySelectorAll<HTMLElement>("a, button"))
    .filter((each) => each.checkVisibility({ visibilityProperty: true }) && !each.parentElement!.closest("a, button"));
  const shown = visible.map((element) => {
    const box = element.getBoundingClientRect();
    const name = element.getAttribute("aria-label") ?? element.textContent!.trim();
    if (box.left < 0 || box.right > width + 0.5) problems.push(`"${name}" is outside the screen`);
    for (const part of [element, ...Array.from(element.querySelectorAll<HTMLElement>("*"))]) {
      // A long username may end with an ellipsis; the button's name has all of it.
      const isUsername = part.textContent === shortened && getComputedStyle(part).textOverflow === "ellipsis";
      if (part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1 && !isUsername) problems.push(`"${name}" is cut off`);
    }
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      const lines = new Set(Array.from(range.getClientRects()).filter((each) => each.width > 1).map((each) => Math.round(each.top)));
      if (lines.size > 1) problems.push(`"${name}" has ${lines.size} lines`);
    }
    return { name, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  });
  for (const [index, one] of shown.entries()) {
    for (const other of shown.slice(index + 1)) {
      const apart = Math.max(other.left - one.right, one.left - other.right, other.top - one.bottom, one.top - other.bottom);
      if (apart < -0.5) problems.push(`"${one.name}" and "${other.name}" overlap`);
    }
  }
  return { problems, shown };
}, username);

for (const language of ["en", "ro"] as const) {
  // The package with the longest name, which has reminders, and a free account without them.
  for (const tier of [null, "guided_support", "free"]) {
    test(`the header fits at every width, in ${language}, ${tier ?? "signed out"}`, async ({ page }) => {
      const username = tier ? await signIn(page, tier) : "";
      await page.addInitScript((code) => localStorage.setItem("unihub.language", code), language);
      const loaded = tier ? page.waitForResponse((response) => response.url().endsWith("/api/applications")) : null;
      await page.goto("/contact");
      await loaded;
      const header = page.getByRole("navigation").first();
      const profile = header.getByRole("button", { name: `${PROFILE[language]}: ${username}` }).filter({ visible: true });
      const toggle = header.getByRole("button", { name: TOGGLE[language], exact: true });
      if (tier) {
        await expect(header.locator("[aria-haspopup=menu]")).toHaveCount(1);
        await expect(profile).toHaveCount(1);
        if (tier === "guided_support") await expect(profile).toHaveAccessibleName(`${PROFILE[language]}: ${username}. ${all[language].reminders.names[1]}`);
      }
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(async () => (await header.boundingBox())!.y).toBe(0); // it slides in

      const menuBelow = tier ? 1280 : 1024;
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const { problems, shown } = await look(page, username);
        expect.soft(problems, `at ${width}`).toEqual([]);
        // One row: logo, five links, quiz, two languages, then package and profile, or sign-in.
        const row = shown.map(({ name }) => name);
        expect.soft(row, `at ${width}`).toHaveLength(width < menuBelow ? (tier ? 3 : 2) : (tier ? 11 : 10));
        expect.soft(shown.map(({ left }) => left), `from left to right at ${width}`).toEqual(shown.map(({ left }) => left).sort((a, b) => a - b));
        expect.soft(await toggle.isVisible(), `the menu button at ${width}`).toBe(width < menuBelow);
        if (tier) {
          expect.soft(row.at(width < menuBelow ? -2 : -1), `at ${width}`).toContain(`${PROFILE[language]}: ${username}`);
          if (width < 400) await expect.soft(profile.getByText(username, { exact: true }).filter({ visible: true }), `only the icon at ${width}`).toHaveCount(0);
          if (width >= menuBelow) await expect.soft(profile.getByText(username, { exact: true }), `the username at ${width}`).toBeVisible();
        }
      }

      // The open menu, whose entries do not touch each other, with the profile still beside its button.
      const narrow = WIDTHS.filter((width) => width < menuBelow);
      await page.setViewportSize({ width: narrow[0], height: 900 });
      await toggle.click();
      await expect(header.getByRole("link").filter({ visible: true })).toHaveCount(tier ? 14 : 8); // with the logo, and the six services that have a page (0026, 0028, 0036)
      await page.waitForTimeout(400); // it opens with a short animation
      for (const width of narrow) {
        await page.setViewportSize({ width, height: 900 });
        const { problems, shown } = await look(page, username);
        expect.soft(problems, `the menu at ${width}`).toEqual([]);
        const menu = shown.slice(tier ? 3 : 2).sort((a, b) => a.top - b.top);
        for (const [index, { name, top }] of menu.entries()) {
          const before = menu[index - 1];
          if (before && before.top !== top) expect.soft(top - before.bottom, `between "${before.name}" and "${name}" at ${width}`).toBeGreaterThan(0);
        }
        if (tier) await expect.soft(profile, `the profile at ${width}`).toBeInViewport({ ratio: 1 });
      }
    });
  }
}

test("the profile panel works with the keyboard alone", async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1280, height: 800 });
  const username = await signIn(page, "application_prep");
  await page.goto("/contact");
  const header = page.getByRole("navigation").first();
  const profile = header.getByRole("button", { name: `My profile: ${username}. Reminders: 1 date`, exact: true }).filter({ visible: true });
  await expect(profile).toBeVisible();
  if (!isMobile) await expect(header.locator("[aria-haspopup=menu]")).toBeVisible();
  const press = async (key: string, times = 1) => {
    for (let count = 0; count < times; count++) await page.keyboard.press(key);
  };
  const focused = (target: Locator) => expect(target).toBeFocused();

  // One stop each, in the order in which they are seen.
  await header.getByRole("link", { name: "UniHub" }).focus();
  if (!isMobile) {
    await press("Tab", 6);
    await focused(header.getByRole("link", { name: "Start quiz", exact: true }));
    await press("Tab");
    await focused(header.getByRole("button", { name: "English", exact: true }));
    await press("Tab", 2);
    await focused(header.locator("[aria-haspopup=menu]"));
  }
  await press("Tab");
  await focused(profile);

  await press("Enter");
  const panel = page.getByRole("dialog", { name: "Reminders", exact: true });
  await expect(panel.getByText(EXAM)).toBeVisible();
  await press("Tab", 2); // the choice, then the link after it
  await focused(panel.getByRole("link", { name: "My applications", exact: true }));
  await press("Tab");
  const last = panel.getByRole("link", { name: "My profile", exact: true });
  await focused(last);
  await expect(last).toBeInViewport({ ratio: 1 });
  await press("Escape");
  await expect(panel).toHaveCount(0);
  await focused(profile);

  await press("Enter");
  await expect(panel).toBeVisible();
  await press("Tab", 3);
  await focused(last);
  await press("Enter");
  await expect(page).toHaveURL(/\/account$/);
  await expect(panel).toHaveCount(0);
});

test("the language switcher is as high as the buttons beside it", async ({ page, isMobile }) => {
  test.skip(isMobile, "it sets both widths itself, so once is enough");
  const header = page.getByRole("navigation").first();
  const visible = (target: Locator) => target.filter({ visible: true });
  const switcher = visible(header.getByRole("group", { name: "Language", exact: true }));
  const quiz = visible(header.getByRole("link", { name: "Start quiz", exact: true }));
  /** Waits until the switcher has the height of each of these, and in a row also the top. */
  const matches = async (where: string, beside: Record<string, Locator>, inRow: boolean) => {
    for (const [name, target] of Object.entries(beside)) {
      await expect(target, `${name}, ${where}`).toHaveCount(1);
      await expect.configure({ soft: true, timeout: 2000 }).poll(async () => {
        const [own, other] = [(await switcher.boundingBox())!, (await target.boundingBox())!];
        const off = { height: own.height - other.height, top: inRow ? own.y - other.y : 0 };
        return Object.entries(off).filter(([, by]) => Math.abs(by) > 0.5).map(([what, by]) => `${what} differs by ${by.toFixed(1)} px`);
      }, `the switcher and ${name}, ${where}`).toEqual([]);
    }
  };

  for (const tier of [null, "guided_support"]) {
    const state = tier ? "signed in" : "signed out";
    const username = tier ? await signIn(page, tier) : "";
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/contact");
    await matches(`${state} at 1280`, {
      "Start quiz": quiz,
      ...(tier
        ? { "the package": visible(header.locator("[aria-haspopup=menu]")), "the profile": visible(header.getByRole("button", { name: `My profile: ${username}` })) }
        : { "Log in": visible(header.getByRole("link", { name: "Log in", exact: true })) }),
    }, true);

    await page.setViewportSize({ width: 390, height: 900 });
    await header.getByRole("button", { name: TOGGLE.en, exact: true }).click();
    await matches(`${state} in the menu at 390`, { "Start quiz": quiz }, false);
  }
});
