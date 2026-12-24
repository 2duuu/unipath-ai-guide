/**
 * What an account keeps, on a 320 px wide screen, against the real API: deleting saved quizzes, and
 * the messages about saved results. Texts come from docs/contracts.md, "Results that stay".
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

/** The account page's tabs are wider than a narrow screen, so there only the contrast is checked. */
async function expectReadable(target: Locator, { fits = true } = {}) {
  await expect(target).toBeVisible();
  // Soft, so that one color does not hide what comes after it.
  expect.soft(await contrast(target), `contrast of ${target}`).toBeGreaterThanOrEqual(4.5);
  if (!fits) return;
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
    /** With the keyboard: on a phone the tabs are wider than the screen, where Playwright cannot tap them. */
    const openTab = async (index: number) => {
      await tab(index).focus();
      await page.keyboard.press("Enter");
      await expect(tab(index)).toHaveAttribute("aria-selected", "true");
    };
    const button = (type: string) => page.getByRole("tabpanel").getByRole("button", { name: new RegExp(`^${t.delete}: ${type}, `) });
    await openTab(2);
    await expectReadable(button(t.quick), { fits: false });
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
    await expectReadable(page.getByRole("alert"), { fits: false });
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
