/**
 * Student journeys through the quiz, against the real API and catalog.
 * Selectors use structure (classes and roles), not visible text, so the same
 * tests run whichever interface language is active.
 */
import { expect, test, type Page } from "@playwright/test";

const question = (page: Page) => page.locator(".question-text");
const next = (page: Page) => page.locator(".nav-button.primary");
const back = (page: Page) => page.locator(".nav-button.secondary");

/** Answer the current question with its first option (or a short free-text answer). */
async function answerCurrent(page: Page) {
  const options = page.locator(".option-button");
  if (await options.count()) {
    await options.first().click();
  } else {
    await page.locator(".text-input").fill("robotics");
  }
}

/** Answer every remaining question and submit; returns how many were answered. */
async function answerToTheEnd(page: Page) {
  for (let answered = 1; answered <= 40; answered++) {
    await expect(question(page)).toBeVisible();
    const before = await question(page).innerText();
    const progress = await page.locator(".progress-text").innerText();
    await answerCurrent(page);
    await next(page).click();
    // Either the next question appears or the quiz submits and results load.
    await expect(async () => {
      const done = await page.locator(".results-header").isVisible();
      const moved =
        (await question(page).isVisible()) &&
        ((await question(page).innerText()) !== before ||
          (await page.locator(".progress-text").innerText()) !== progress);
      expect(done || moved).toBe(true);
    }).toPass({ timeout: 20_000 });
    if (await page.locator(".results-header").isVisible()) return answered;
  }
  throw new Error("quiz did not finish within 40 questions");
}

async function expectRankedResults(page: Page) {
  await expect(page.locator(".results-header")).toBeVisible();
  const cards = page.locator(".match-card");
  await expect(cards.first()).toBeVisible();
  const scores = (await page.locator(".score-circle").allInnerTexts()).map(Number);
  expect(scores.length).toBeGreaterThan(0);
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  for (const score of scores) expect(score).toBeGreaterThanOrEqual(0);
  for (const score of scores) expect(score).toBeLessThanOrEqual(100);
  // Every match explains itself.
  for (const reason of await page.locator(".match-reasoning p").allInnerTexts()) {
    expect(reason.trim().length).toBeGreaterThan(10);
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
});

test("quick quiz: an answer is required, answers survive going back, results are ranked and explained", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/quiz");
  await expect(question(page)).toBeVisible();
  const first = await question(page).innerText();

  // Required-answer validation: cannot continue without answering.
  await expect(next(page)).toBeDisabled();
  await page.locator(".option-button").first().click();
  await expect(page.locator(".option-button").first()).toHaveClass(/selected/);
  await expect(next(page)).toBeEnabled();

  // Back/next keeps the answer.
  await next(page).click();
  await expect(question(page)).not.toHaveText(first);
  await back(page).click();
  await expect(question(page)).toHaveText(first);
  await expect(page.locator(".option-button").first()).toHaveClass(/selected/);
  await next(page).click();

  const answered = await answerToTheEnd(page);
  expect(answered).toBeGreaterThan(3);
  await expectRankedResults(page);
  expect(errors).toEqual([]);
});

test("quiz answers and navigation work with the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard journey runs on desktop");
  await page.goto("/quiz");
  await expect(question(page)).toBeVisible();
  const first = await question(page).innerText();

  await page.locator(".option-button").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".option-button").first()).toHaveClass(/selected/);
  await next(page).focus();
  await page.keyboard.press("Enter");
  await expect(question(page)).not.toHaveText(first);
});

test("full quiz: program recommendations after the quick quiz", async ({ page }) => {
  await page.goto("/quiz");
  await answerToTheEnd(page);
  await expectRankedResults(page);

  // The main action on the results page starts the full (extended) quiz.
  await page.locator(".results-actions .action-button.primary").last().click();
  await expect(question(page)).toBeVisible();
  await answerToTheEnd(page);
  await expectRankedResults(page);
});
