/**
 * What an account keeps, on a 320 px wide screen, against the real API: deleting saved quizzes, and
 * the messages about saved results. Texts come from docs/contracts.md, "Results that stay".
 * And the account page itself on a phone: every section fits, with nothing cut off (WCAG 1.4.10).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import romanian from "../src/test/romanian.json" with { type: "json" };

const ACCOUNT = {
  en: { ...romanian.account, delete: "Delete", deleted: "Quiz deleted.", failed: "We could not delete this quiz. Please try again.",
    comparisonStays: "The programs saved for comparison stay. You can delete them on the Compare page.", quick: "Quick quiz", full: "Full quiz" },
  ro: { ...romanian.account, quick: "Test rapid", full: "Test complet" },
};
const COMPARE = {
  en: { delete: "Delete these results", takeQuiz: "Take the full quiz to compare the programs that match you.",
    deleteFailed: "We could not delete the results saved in your account. Please try again.", loadFailed: "We could not load your saved results.",
    addProgram: "Add a program", tryAgain: "Try again" },
  ro: romanian.ui,
};

async function finishQuiz(page: Page) {
  for (let answered = 0; answered < 40; answered++) {
    const progress = await page.locator(".progress-text").innerText();
    const options = page.locator(".option-button");
    if (await options.count()) await options.first().click();
    else await page.locator(".text-input").fill("robotics");
    await page.locator(".nav-button.primary").click();
    await expect(async () => {
      const done = await page.locator(".results-header").isVisible();
      expect(done || (await page.locator(".progress-text").innerText({ timeout: 100 })) !== progress).toBe(true);
    }).toPass({ timeout: 20_000 });
    if (await page.locator(".results-header").isVisible()) return;
  }
  throw new Error("The quiz did not finish within 40 questions");
}

async function tabTo(target: Locator) {
  for (let presses = 0; presses < 200; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

const expectNoPageOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** The contrast of an element's text with the first background behind it. */
const contrast = (target: Locator) => target.evaluate((element) => {
  const parse = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let behind: Element | null = element;
  while (behind && (parse(getComputedStyle(behind).backgroundColor)[3] ?? 1) === 0) behind = behind.parentElement;
  const [text, back] = [getComputedStyle(element).color, behind ? getComputedStyle(behind).backgroundColor : "rgb(255,255,255)"]
    .map((color) => luminance(parse(color).slice(0, 3)));
  return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
});

async function expectReadable(target: Locator) {
  await expect(target).toBeVisible();
  // Soft, so that one color does not hide what comes after it.
  expect.soft(await contrast(target), `contrast of ${target}`).toBeGreaterThanOrEqual(4.5);
  const box = await target.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
}

for (const language of ["en", "ro"] as const) {
  test(`a student deletes saved quizzes and then the comparison, on a narrow screen (${language})`, async ({ page }) => {
    test.slow();
    const t = ACCOUNT[language];
    const c = COMPARE[language];
    await page.setViewportSize({ width: 320, height: 640 });
    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const response = await page.request.post("/api/auth/register", {
      data: { username, email: `${username}@example.com`, password: "synthetic-password-1" },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const { access_token } = await response.json();
    await page.goto("/");
    await page.evaluate(([token, language]) => {
      localStorage.setItem("access_token", token);
      localStorage.setItem("unihub.language", language);
    }, [access_token, language]);

    // Both quizzes are saved without a button.
    await page.goto("/quiz");
    await finishQuiz(page);
    await expectReadable(page.locator(".quiz-notice [role=status]"));
    await page.locator(".results-actions .action-button.primary").last().click();
    await expect(page.locator(".question-text")).toBeVisible();
    await finishQuiz(page);
    await expectReadable(page.locator(".quiz-notice [role=status]"));
    await expectNoPageOverflow(page);
    const history = async (list: string) => (await (await page.request.get(`/api/quiz/${list}`, {
      headers: { Authorization: `Bearer ${access_token}` },
    })).json())[`quiz_${list}`].map((quiz: { quiz_type: string }) => quiz.quiz_type);
    await expect.poll(() => history("attempts")).toEqual(["extended", "initial"]);
    expect(await history("results")).toEqual(["initial"]);

    // The quick quiz is under "AI results" too. The failure first, with the keyboard.
    await page.goto("/account");
    const tab = (index: number) => page.getByRole("tab").nth(index);
    /** With the keyboard. The next test taps them. */
    const openTab = async (index: number) => {
      await tab(index).focus();
      await page.keyboard.press("Enter");
      await expect(tab(index)).toHaveAttribute("aria-selected", "true");
    };
    const button = (type: string) => page.getByRole("tabpanel").getByRole("button", { name: new RegExp(`^${t.delete}: ${type}, `) });
    await openTab(2);
    await expectReadable(button(t.quick));
    const messages: string[] = [];
    let accept = true;
    page.on("dialog", (dialog) => {
      messages.push(dialog.message());
      return accept ? dialog.accept() : dialog.dismiss();
    });
    await page.route("**/api/quiz/attempts/*", (route) => route.fulfill({ status: 500, json: { detail: "Synthetic" } }));
    await tabTo(button(t.quick));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(t.failed);
    await expectReadable(page.getByRole("alert"));
    await expect.soft(button(t.quick), "focus after a failure, to try again").toBeFocused({ timeout: 1000 });
    await button(t.quick).focus();
    await page.unroute("**/api/quiz/attempts/*");
    accept = false;
    await page.keyboard.press("Enter");
    await expect.poll(() => messages.length).toBe(2);
    expect(await history("attempts")).toHaveLength(2);

    accept = true;
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: t.deleted })).toBeVisible();
    await expect(tab(2)).toBeFocused();
    await expect(button(t.quick)).toHaveCount(0);
    expect(await history("attempts")).toEqual(["extended"]);
    expect(await history("results")).toEqual([]);
    await openTab(1);
    await expect(button(t.quick)).toHaveCount(0);
    await openTab(2);
    await button(t.full).click();
    await expect(button(t.full)).toHaveCount(0);
    expect(messages.at(-1)).toContain(t.comparisonStays);
    expect(await history("attempts")).toEqual([]);

    // The comparison stays until it is deleted itself.
    await page.route("**/api/quiz/latest-results", (route) => route.fulfill({ status: 500, json: { detail: "Synthetic" } }));
    await page.goto("/");
    await page.evaluate(() => sessionStorage.clear());
    await page.goto("/compare");
    const panel = page.getByRole("tabpanel");
    await expect(panel.getByRole("alert")).toContainText(c.loadFailed);
    await expectReadable(panel.getByRole("alert").locator("p").first());
    await page.unroute("**/api/quiz/latest-results");
    await tabTo(panel.getByRole("button", { name: c.tryAgain }));
    await page.keyboard.press("Enter");
    const remove = panel.getByRole("button", { name: c.delete });
    await expectReadable(remove);
    await expectReadable(panel.locator(".comparison-kept p"));
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await expectNoPageOverflow(page);

    await page.route("**/api/quiz/latest-results", (route) => route.fulfill({ status: 500, json: { detail: "Synthetic" } }));
    await tabTo(remove);
    expect(await remove.evaluate((element) => {
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(element);
      return (outlineStyle !== "none" && parseFloat(outlineWidth) > 0) || boxShadow !== "none";
    })).toBe(true); // focus is visible
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("alert")).toContainText(c.deleteFailed);
    await expectReadable(panel.getByRole("alert"));
    await expect.soft(remove, "focus after a failure, to try again").toBeFocused({ timeout: 1000 });
    await remove.focus();
    await page.unroute("**/api/quiz/latest-results");
    await page.keyboard.press("Enter");
    await expect(panel).toContainText(c.takeQuiz);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.reload();
    await expect(panel).toContainText(c.takeQuiz);
  });
}

/** The API with version 2 of the quiz (playwright.config.ts). */
const API_V2 = "http://127.0.0.1:8085";
// Without a place where a line could break
const LONG_NAME = "syntheticstudentwithlongname", LONG_ADDRESS = "syntheticstudentwithaverylongaddress";

/**
 * The text in the page's own part that is not wholly on a screen of this width, reaches out of a box around it (also one
 * that would hide the rest), or lies on other text. A page that only hides what is too wide fails too.
 */
const textThatDoesNotFit = (page: Page, width: number) => page.evaluate((width) => {
  const main = document.querySelector("main")!;
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  const found = new Set<string>();
  const lines: { node: Node; text: string; box: DOMRect }[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent!.trim();
    const parent = walker.currentNode.parentElement!;
    if (!text || parent.closest(".sr-only")) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    for (const box of Array.from(range.getClientRects())) {
      if (box.width === 0) continue;
      const name = `"${text.slice(0, 40)}"`;
      if (box.left < -1 || box.right > width + 1) found.add(`${name} is off the screen`);
      for (let around: Element = parent; around !== main; around = around.parentElement!) {
        const { display, overflowY } = getComputedStyle(around);
        const outer = around.getBoundingClientRect();
        const isOut = display !== "inline" && (box.left < outer.left - 1 || box.right > outer.right + 1);
        const isTall = (around.matches("button, a, [role=tab]") || overflowY !== "visible") && display !== "inline"
          && (box.top < outer.top - 1 || box.bottom > outer.bottom + 1);
        if (isOut || isTall) found.add(`${name} is out of its ${around.tagName.toLowerCase()}`);
      }
      lines.push({ node: walker.currentNode, text: name, box });
    }
    // A line may end between words or after a hyphen, but only the long name and address may break inside a word.
    for (const { 0: word, index } of walker.currentNode.textContent!.matchAll(/[^\s/\-–—]+/gu)) {
      if (word.includes("syntheticstudent")) continue;
      range.setStart(walker.currentNode, index);
      range.setEnd(walker.currentNode, index + word.length);
      const tops = Array.from(range.getClientRects()).filter((box) => box.width > 0).map((box) => box.top);
      if (Math.max(...tops) - Math.min(...tops) > 5) found.add(`"${word}" is split over two lines`);
    }
  }
  lines.forEach((one, index) => lines.slice(index + 1).forEach((other) => {
    const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
    const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
    // The boxes of two close lines overlap a little without the letters touching, more so in a heading that wraps.
    if (one.node !== other.node && across > 1 && down > 5) found.add(`${one.text} lies on ${other.text}`);
  }));
  const sideways = document.documentElement.scrollWidth - width;
  if (sideways > 0) found.add(`the page scrolls ${sideways} px sideways`);
  return [...found];
}, width);

for (const language of ["en", "ro"] as const) {
  test(`the account page fits a phone in every section (${language})`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "about phones only");
    const dictionary = `../src/i18n/${language}.ts`; // a variable, because tsconfig.node.json does not know the "@" imports
    const { account: { sidebar }, explanation } = (await import(dictionary))[language];
    const suffix = `${Date.now()}`.slice(-6) + Math.floor(Math.random() * 90 + 10);
    const username = LONG_NAME.slice(0, 20) + suffix;
    const post = async (path: string, data: object, headers = {}) => {
      const response = await page.request.post(API_V2 + path, { data, headers });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const { access_token } = await post("/api/auth/register", {
      username, email: `${LONG_ADDRESS}${suffix}@example.com`, password: "synthetic-password-1",
    });
    const own = { Authorization: `Bearer ${access_token}` };
    const answers = { fields: { options: ["computing_it"] }, subjects: ["art", "music"], budget: "up_to_5000", countries: ["RO"] };
    const { matches } = await post("/api/submit/initial", {
      quiz_version: 2, answers: Object.entries(answers).map(([question_id, answer]) => ({ question_id, answer })),
    }, own);
    const names: string[] = matches.map((match: { university_name: string }) => match.university_name);
    await post("/api/quiz/save-attempt", {
      quiz_type: "initial", quiz_version: 2, num_questions: 11, score_percentage: 80, quiz_answers: answers, matched_universities: names,
      main_match: names.sort((a, b) => b.length - a.length)[0],
    }, own);
    await post("/api/user/claim-package", { package_tier: "decision_clarity" }, own); // also gives an invoice

    await page.route("**/api/**", (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: API_V2 + pathname + search });
    });
    await page.addInitScript(([token, language]) => {
      localStorage.setItem("access_token", token);
      localStorage.setItem("unihub.language", language);
    }, [access_token, language]);
    await page.emulateMedia({ reducedMotion: "reduce" });

    const problems: Record<string, string[]> = {};
    const check = async (place: string) => {
      for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        const found = await textThatDoesNotFit(page, width);
        if (found.length) problems[`${place}, ${width} px`] = found;
      }
    };
    const open = (section: string) => page.locator("main nav").getByRole("button", { name: sidebar[section], exact: true }).tap();
    const card = page.locator("main .lg\\:col-span-3");

    /** When the page has slid in from the side. */
    const arrived = () => expect.poll(() => card.evaluate((element) => getComputedStyle(element).transform)).toBe("none");

    // With a package: what it includes, how to leave it, and the invoice.
    await page.goto("/account");
    await arrived();
    await open("package");
    await expect(card.getByRole("listitem").first()).toBeVisible();
    await expect(card.getByRole("button")).toBeVisible();
    await check("package");
    await open("payments");
    await expect(card).toContainText("INV-");
    await check("payments");

    // Without one the download buttons are longer.
    await post("/api/user/claim-package", { package_tier: "free" }, own);
    await page.reload();
    await arrived();
    for (const section of ["package", "results", "appointments"]) {
      await open(section);
      await expect(card.getByText(section === "results" ? names[0] : /\p{L}/u).first()).toBeVisible();
      await check(`${section}, free`);
    }
    await open("profile");
    const tab = (index: number) => page.getByRole("tab").nth(index);
    const panel = page.getByRole("tabpanel");
    await expect(panel).toContainText(LONG_ADDRESS);
    await check("profile, first tab");
    await tab(0).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(1)).toHaveAttribute("aria-selected", "true");
    await panel.getByRole("button", { name: explanation.explain, exact: true }).click();
    await expect(panel.getByRole("heading", { name: explanation.heading, exact: true })).toBeFocused();
    await check("profile, second tab");
    await tab(1).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(2)).toHaveAttribute("aria-selected", "true");
    await expect(panel).toContainText(names[0]);
    await check("profile, third tab");
    expect(problems).toEqual({});

    for (const index of [0, 1, 2]) {
      await tab(index).tap();
      await expect(tab(index)).toHaveAttribute("aria-selected", "true");
    }
  });
}
