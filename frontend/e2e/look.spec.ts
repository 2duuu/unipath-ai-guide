/**
 * The public pages in a real browser (docs/decisions/0039-new-look.md): nothing scrolls sideways, the link to the form for a session, contrast,
 * and nothing moves with reduced motion. What the pages say and do: Index.look.test.tsx, HowItWorks.look.test.tsx and Navbar.current.test.tsx.
 */
import { expect, test, type Page } from "@playwright/test";
import texts from "../src/test/lookText.json" with { type: "json" };

const LANGUAGES = ["en", "ro"] as const;
const PAGES = ["/", "/how-it-works", "/packages", "/universities", "/contact"];
const BOOK = { en: "Book now", ro: "Programează-te acum" };

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors, "errors on the page").toEqual([]));

const speak = (page: Page, language: string) => page.addInitScript((code) => localStorage.setItem("unihub.language", code), language);
async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
/** Goes down the page one screen at a time. */
async function everyScreen(page: Page, look: (at: string) => Promise<void>) {
  const { height, screen } = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, screen: window.innerHeight }));
  for (let top = 0; top < height; top += screen) {
    await page.evaluate((to) => window.scrollTo({ top: to, behavior: "instant" }), top);
    await look(`${top} px down`);
  }
}

/** Visible text that does not fit between the sides of the screen. The pages cut it off there, so it does not make them wider. */
const cutOff = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const isOutside = Array.from(range.getClientRects()).some(({ left, right, width }) => width > 1 && (left < -1 || right > document.documentElement.clientWidth + 1));
    if (isOutside && !walker.currentNode.parentElement!.closest("[aria-hidden=true]")) found.push(walker.currentNode.textContent!.trim());
  }
  return found;
});

for (const language of LANGUAGES) {
  test(`no page scrolls sideways at any width, in ${language}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the widths are the same");
    await speak(page, language);
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await open(page, path);
        await everyScreen(page, async (at) => {
          expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}, ${at}`).toBeLessThanOrEqual(width);
        });
        expect.soft(await cutOff(page), `cut off on ${path} at ${width}`).toEqual([]);
      }
    }
  });

  test(`"Book now" and its address show the form for a session below the header, in ${language}`, async ({ page }) => {
    await speak(page, language);
    const expectForm = async () => {
      await expect(page).toHaveURL(/\/contact#session$/);
      await expect(page.locator("#session")).toBeVisible();
      // From the bottom of the header, which slides in, to the top of the form.
      const distance = () => page.evaluate(() =>
        document.getElementById("session")!.getBoundingClientRect().top - document.querySelector("nav")!.getBoundingClientRect().bottom);
      await page.waitForTimeout(1500); // the page may scroll there smoothly
      expect(await distance()).toBeGreaterThanOrEqual(0);
      expect(await distance()).toBeLessThan(page.viewportSize()!.height / 3);
    };
    await page.goto("/contact#session");
    await expectForm();
    await open(page, "/");
    await page.getByRole("link", { name: BOOK[language], exact: true }).click();
    await expectForm();
  });
}

test("nothing moves with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const expectStill = async (path: string) => {
    await open(page, path);
    await page.waitForLoadState("networkidle");
    await everyScreen(page, async (at) => {
      await page.waitForTimeout(300);
      const running = await page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === "running").length);
      expect.soft(running, `animations on ${path}, ${at}`).toBe(0);
      // Also what a script or a canvas moves.
      const before = await page.screenshot();
      await page.waitForTimeout(400);
      expect.soft(before.equals(await page.screenshot()), `${path} looks the same a moment later, ${at}`).toBe(true);
    });
  };
  await expectStill("/");
  await expect(page.getByRole("radio", { name: texts.en.choices[0][0] })).toBeChecked();
  await expectStill("/how-it-works");
  const last = page.getByRole("button", { name: "Personalised recommendations" });
  await last.scrollIntoViewIfNeeded();
  await page.waitForTimeout(7000); // longer than a step takes when they play
  await expect(last).toHaveAttribute("aria-current", "step");
  await expect(page.locator("[aria-current=step]")).toHaveCount(1);
});

// A phone held upright and sideways, and a small laptop.
for (const [width, height] of [[390, 844], [844, 390], [1024, 768]]) {
  test(`the picture of the page about the AI does not hide the steps at ${width} x ${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the sizes are the same");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await open(page, "/how-it-works");
    const buttons = page.getByRole("main").getByRole("button");
    await expect(buttons).toHaveCount(5);
    // With the keyboard, down and up again: the button with the focus can be seen.
    const isSeen = () => page.evaluate(() => {
      const { left, top, width, height } = document.activeElement!.getBoundingClientRect();
      return document.activeElement!.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    });
    await buttons.first().focus();
    for (const [step, key] of [[1, "Tab"], [2, "Tab"], [3, "Tab"], [4, "Tab"], [5, "Shift+Tab"], [4, "Shift+Tab"], [3, "Shift+Tab"], [2, "Shift+Tab"], [1, "Tab"]] as const) {
      await expect(buttons.nth(step - 1)).toBeFocused();
      expect.soft(await isSeen(), `the button of step ${step}, before ${key}`).toBe(true);
      await page.keyboard.press(key);
    }
    // While scrolling: each step's text can be read somewhere.
    const readable = await page.evaluate(() => Array.from(document.querySelectorAll("main ol li")).map((step) => {
      const text = Array.from(step.querySelectorAll("p")).at(-1)!;
      for (let top = 0; top < document.documentElement.scrollHeight; top += 20) {
        window.scrollTo({ top, behavior: "instant" });
        const box = text.getBoundingClientRect();
        if ([box.top + 4, box.bottom - 4].every((y) => text.contains(document.elementFromPoint(box.left + 20, y)))) return true;
      }
      return false;
    }));
    expect.soft(readable, "the texts of the steps").toEqual([true, true, true, true, true]);
  });
}

/** Visible text with too little contrast. Text over a linear gradient is measured against the worst colour behind it.
 * Text over a picture or another gradient, and text that is part of a picture, is left out. */
const hardToRead = (page: Page) => page.evaluate(() => {
  const rgba = (color: string) => { const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number); return [r, g, b, a]; };
  const over = (front: number[], back: number[]) => [0, 1, 2].map((each) => front[each] * front[3] + back[each] * (1 - front[3]));
  const light = (rgb: number[]) => rgb.map((each) => each / 255).map((each) => (each <= 0.04045 ? each / 12.92 : ((each + 0.055) / 1.055) ** 2.4))
    .reduce((sum, each, index) => sum + each * [0.2126, 0.7152, 0.0722][index], 0);
  /** The colours of a linear gradient of solid colours behind this text, or null for another background. */
  const colorsBehind = (element: Element, text: DOMRect) => {
    const [, angle, rest] = getComputedStyle(element).backgroundImage.match(/^linear-gradient\((?:([\d.]+)deg, )?(rgb\((?:(?!gradient|rgba|url).)*)\)$/) ?? [];
    if (!rest) return null;
    const stops = [...rest.matchAll(/(rgb\([^)]*\))(?: ([\d.]+)%)?/g)]
      .map(([, color, at], index, all) => ({ color: rgba(color), at: at ? Number(at) / 100 : index / (all.length - 1) }));
    const box = element.getBoundingClientRect();
    const turn = (Number(angle ?? 180) * Math.PI) / 180;
    const length = Math.abs(box.width * Math.sin(turn)) + Math.abs(box.height * Math.cos(turn));
    const places = [[text.left, text.top], [text.right, text.top], [text.left, text.bottom], [text.right, text.bottom]].map(([x, y]) =>
      Math.min(1, Math.max(0, 0.5 + ((x - box.left - box.width / 2) * Math.sin(turn) - (y - box.top - box.height / 2) * Math.cos(turn)) / length)));
    const colorAt = (place: number) => {
      const next = stops.findIndex(({ at }) => at >= place);
      if (next <= 0) return (next ? stops.at(-1)! : stops[0]).color;
      const [from, to] = [stops[next - 1], stops[next]];
      return over([...to.color.slice(0, 3), (place - from.at) / (to.at - from.at)], from.color);
    };
    const [first, last] = [Math.min(...places), Math.max(...places)];
    return [colorAt(first), colorAt(last), ...stops.filter(({ at }) => at > first && at < last).map(({ color }) => color)];
  };
  const found: string[] = [];
  let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent!.trim();
    const element = walker.currentNode.parentElement!;
    // The footer and the logo stay as they are.
    if (element.closest("a")?.textContent!.trim() === "UniHub") continue;
    if (!text || element.closest("[aria-hidden=true], svg, footer") || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    element.scrollIntoView({ block: "center", behavior: "instant" });
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const box = range.getClientRects()[0];
    if (!box || box.width <= 1) continue; // only for a screen reader
    const stack = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!stack.includes(element)) continue;
    const layers: number[][] = [];
    let ends: number[][] = [[255, 255, 255]];
    let isPlain = true;
    for (const each of stack.slice(stack.indexOf(element))) {
      const style = getComputedStyle(each);
      if (style.backgroundImage !== "none") {
        const colors = colorsBehind(each, box);
        if (colors) {
          ends = colors;
          break;
        }
        isPlain = false;
      }
      if (each.matches("img, canvas, svg, svg *")) isPlain = false;
      const color = rgba(style.backgroundColor);
      if (color[3] > 0) layers.push(color);
      if (!isPlain || color[3] === 1) break;
    }
    if (!isPlain) continue;
    layers.reverse();
    const style = getComputedStyle(element);
    const size = parseFloat(style.fontSize);
    const isLarge = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const ratio = Math.min(...ends.map((end) => {
      const back = layers.reduce((below, each) => over(each, below), end.slice(0, 3));
      const [one, two] = [light(over(rgba(style.color), back)), light(back)];
      return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
    }));
    checked++;
    if (ratio < (isLarge ? 3 : 4.5)) found.push(`${ratio.toFixed(2)} "${text}"`);
  }
  return { checked, found };
});

test("the texts of the homepage and of the page about the AI can be read", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // nothing is on its way while it is measured
  for (const path of ["/", "/how-it-works"]) {
    await open(page, path);
    await everyScreen(page, () => page.waitForTimeout(100));
    await page.waitForTimeout(700);
    const { checked, found } = await hardToRead(page);
    expect.soft(checked, `texts measured on ${path}`).toBeGreaterThan(10);
    expect.soft(found, path).toEqual([]);
  }
});
