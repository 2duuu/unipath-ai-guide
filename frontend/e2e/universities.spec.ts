/**
 * The universities page lists the catalog and filters it by search.
 */
import { expect, test } from "@playwright/test";

test("universities page lists the catalog and filters it by search", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // The original Romanian path; later versions redirect it to the English one.
  await page.goto("/facultati");
  const cards = page.locator("h3.font-display");
  await expect(cards.first()).toBeVisible();
  const total = await cards.count();
  expect(total).toBeGreaterThan(10);

  // Search narrows the list to matching names (stable catalog record).
  await page.getByRole("textbox").first().fill("Babes-Bolyai");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Babes-Bolyai");

  // An empty search result is handled, and clearing restores the list.
  await page.getByRole("textbox").first().fill("zzzz-no-such-university");
  await expect(cards).toHaveCount(0);
  await page.getByRole("textbox").first().fill("");
  await expect(cards).toHaveCount(total);

  expect(errors).toEqual([]);
});
