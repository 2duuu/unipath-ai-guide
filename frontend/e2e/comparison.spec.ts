/**
 * Student journeys: results -> compare -> export, against the real API and catalog.
 * Names and texts come from docs/contracts.md, "Program comparison and exports".
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { pdfText, pdfWords, readPdf, readXlsx, squash } from "../src/test/readFiles";

type Press = (target: Locator) => Promise<void>;
const byPointer: Press = (target) => target.click();
/** Reaches the target with Tab only, then presses Enter. */
const byKeyboard: Press = async (target) => {
  await tabTo(target);
  await target.page().keyboard.press("Enter");
};

async function tabTo(target: Locator) {
  const focused = () => target.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < 300; presses++) {
    if (await focused()) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

/** Answers every question with its first option and waits for the results. */
async function finishQuiz(page: Page, press: Press) {
  for (let answered = 0; answered < 40; answered++) {
    const progress = await page.locator(".progress-text").innerText();
    const options = page.locator(".option-button");
    if (await options.count()) {
      await press(options.first());
    } else {
      await press(page.locator(".text-input"));
      await page.keyboard.type("robotics");
    }
    await press(page.locator(".nav-button.primary"));
    await expect(async () => {
      const done = await page.locator(".results-header").isVisible();
      expect(done || (await page.locator(".progress-text").innerText({ timeout: 100 })) !== progress).toBe(true);
    }).toPass({ timeout: 20_000 });
    if (await page.locator(".results-header").isVisible()) return;
  }
  throw new Error("The quiz did not finish within 40 questions");
}

async function openProgramResults(page: Page, press = byPointer) {
  await page.goto("/quiz");
  await expect(page.locator(".question-text")).toBeVisible();
  await finishQuiz(page, press);
  // The second action on the quick quiz's results starts the full quiz.
  await press(page.locator(".results-actions .action-button").nth(1));
  await expect(page.locator(".question-text")).toBeVisible();
  await finishQuiz(page, press);
  await expect(page.locator(".match-card").nth(3)).toBeVisible(); // enough to pass the limit
}

const card = (page: Page, index: number) => page.locator(".match-card").nth(index);
const programName = (page: Page, index: number) => card(page, index).locator("h3").innerText();
const addButton = (page: Page, index: number) => card(page, index).getByRole("button", { name: /^(Add to comparison|Adaugă la comparație): / });

/** Creates an account through the API and signs the open page in, as a sign-in in another tab does. */
async function signIn(page: Page) {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const response = await page.request.post("/api/auth/register", {
    data: { username, email: `${username}@example.com`, password: "synthetic-password-1" },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { access_token } = await response.json();
  await page.evaluate((token) => localStorage.setItem("access_token", token), access_token);
  return () => claimPackageWith(page, access_token);
}

async function claimPackageWith(page: Page, accessToken: string) {
  const claim = await page.request.post("/api/user/claim-package", {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { package_tier: "decision_clarity" },
  });
  expect(claim.ok(), await claim.text()).toBe(true);
}

async function download(page: Page, button: Locator, press = byPointer) {
  const [file] = await Promise.all([page.waitForEvent("download"), press(button)]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(await file.path())) };
}

const expectNoPageOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
});

test("a student compares programs and exports them once the package allows it", async ({ page, isMobile }) => {
  test.slow();
  await openProgramResults(page);
  const section = page.getByRole("region", { name: "Compare programs" });
  await expect(section.getByText("You have not added any programs yet.")).toBeVisible();

  const names = [];
  for (const index of [0, 1, 2]) {
    names.push(await programName(page, index));
    await addButton(page, index).click();
  }
  const articles = section.getByRole("article");
  await expect(articles).toHaveCount(3);
  for (const index of [0, 1, 2]) {
    await expect(articles.nth(index)).toContainText(names[index]);
    await expect(articles.nth(index)).toContainText(await card(page, index).locator(".score-circle").innerText());
    await expect(articles.nth(index).getByText("Unknown", { exact: true }).first()).toBeVisible(); // tuition, at least
  }
  const total = Number(/\b\d+ of (\d+)\b/.exec(await articles.first().innerText())?.[1]);
  expect(total).toBeGreaterThanOrEqual(4);

  await addButton(page, 3).click();
  await expect(page.getByRole("alert")).toContainText("You can compare up to 3 programs.");
  await page.getByRole("button", { name: "Keep my selection" }).click();
  await expect(articles).toHaveCount(3);

  await expectNoPageOverflow(page);
  if (isMobile) {
    const scroller = articles.first().locator("xpath=ancestor::*[@tabindex='0'][1]");
    await scroller.focus();
    await expect(scroller).toBeFocused();
    expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await articles.last().scrollIntoViewIfNeeded();
    await expect(articles.last()).toBeInViewport();
  }

  const pdf = page.getByRole("button", { name: "Download PDF" });
  const excel = page.getByRole("button", { name: "Download Excel" });
  await excel.click();
  await expect(page.getByRole("alert").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("alert").getByRole("link", { name: "Sign in" })).not.toHaveAttribute("target", "_blank");

  const claimPackage = await signIn(page);
  for (const button of [pdf, excel]) {
    const [refusal] = await Promise.all([page.waitForResponse("**/api/exports/comparison"), button.click()]);
    expect(refusal.status()).toBe(403);
    await expect(page.getByRole("alert").getByRole("link", { name: "See packages" })).toHaveAttribute("target", "_blank");
  }
  await expect(articles).toHaveCount(3);

  await claimPackage();
  // A fourth program goes only into the PDF.
  names.push(await programName(page, 3));
  await page.getByRole("group", { name: "Programs in the PDF" }).getByRole("checkbox", { checked: false }).first().check();
  const document = await download(page, pdf);
  expect(document.name).toMatch(/^UniHub_comparison_\d{4}-\d{2}-\d{2}\.pdf$/);
  const pages = await readPdf(document.bytes);
  const text = pdfText(pages);
  for (const name of names.slice(0, 3)) expect(text).toContain(squash(name));
  expect(pdfWords(pages).match(new RegExp(`\\b\\d+ of ${total}\\b`, "g"))?.length).toBeGreaterThanOrEqual(4);

  const workbook = await download(page, excel);
  expect(workbook.name).toMatch(/^UniHub_programs_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const [programs] = readXlsx(workbook.bytes);
  expect(programs.rows.slice(1).map(([rank]) => rank)).toEqual(Array.from({ length: total }, (_, index) => index + 1));
  for (const name of names) expect(programs.rows.map((row) => row[1])).toContain(name);
  expect(page.url()).toMatch(/\/quiz$/);
});

test("a student who creates an account from the downloads keeps the quiz and the comparison", async ({ page }) => {
  test.slow();
  await openProgramResults(page);
  const names = [await programName(page, 2), await programName(page, 0)];
  const shown = await page.locator(".match-card").count();
  await addButton(page, 2).click();
  await addButton(page, 0).click();
  await page.getByRole("button", { name: "Download PDF" }).click();
  await page.getByRole("alert").getByRole("link", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/login(\?|$)/);
  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/signup(\?|$)/);
  // The sign-in page has a #username too, so wait for the form itself.
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  await page.locator("#username").fill(username);
  await page.locator("#email").fill(`${username}@example.com`);
  await page.locator("#password").fill("synthetic-password-1");
  await page.locator("#confirmPassword").fill("synthetic-password-1");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/quiz$/);
  const section = page.getByRole("region", { name: "Compare programs" });
  const articles = section.getByRole("article");
  await expect(articles).toHaveCount(2);
  for (const [position, name] of names.entries()) await expect(articles.nth(position)).toContainText(name);
  await expect(page.locator(".match-card")).toHaveCount(shown);
  const heading = section.getByRole("heading", { name: "Compare programs" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();

  const token = await page.evaluate(() => localStorage.getItem("access_token"));
  const saved = await page.request.get("/api/quiz/attempts", { headers: { Authorization: `Bearer ${token}` } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const { quiz_attempts: attempts } = await saved.json();
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ quiz_type: "extended", main_match: await programName(page, 0) });
  expect(attempts[0].matched_universities).toHaveLength(shown);
  expect(await page.evaluate(() => localStorage.getItem("pendingQuizSave"))).toBeNull();

  await claimPackageWith(page, token!);
  const pdf = await download(page, page.getByRole("button", { name: "Download PDF" }));
  const text = pdfText(await readPdf(pdf.bytes));
  for (const name of names) expect(text).toContain(squash(name));
});

test("the whole journey works with the keyboard alone", async ({ page }) => {
  test.slow();
  await openProgramResults(page, byKeyboard);
  const names = await Promise.all([0, 1, 2, 3].map((index) => programName(page, index)));
  for (const index of [0, 1, 2, 3]) await byKeyboard(addButton(page, index));

  const alert = page.getByRole("alert");
  await expect(alert).toBeFocused();
  await byKeyboard(alert.getByRole("button", { name: /^Replace / }).nth(1));
  const section = page.getByRole("region", { name: "Compare programs" });
  const articles = section.getByRole("article");
  for (const [position, index] of [0, 3, 2].entries()) await expect(articles.nth(position)).toContainText(names[index]);

  await byKeyboard(articles.first().getByRole("button", { name: /^Remove from comparison: / }));
  await expect(articles).toHaveCount(2);
  await expect(section.getByRole("heading", { name: "Compare programs" })).toBeFocused();

  const claimPackage = await signIn(page);
  await claimPackage();
  const box = page.getByRole("group", { name: "Programs in the PDF" }).getByRole("checkbox").first();
  const checked = await box.isChecked();
  await tabTo(box);
  await page.keyboard.press("Space");
  await expect(box).toBeChecked({ checked: !checked });
  const pdf = await download(page, page.getByRole("button", { name: "Download PDF" }), byKeyboard);
  expect(pdf.name).toMatch(/\.pdf$/);
  const excel = await download(page, page.getByRole("button", { name: "Download Excel" }), byKeyboard);
  expect(excel.name).toMatch(/\.xlsx$/);
});

// WCAG 2.2, 2.4.11: the fixed page header and the "Go to comparison" button must not cover the focus.
test("tabbing backwards never hides the focused control", async ({ page }) => {
  await openProgramResults(page);
  for (const index of [0, 1, 2]) await addButton(page, index).click();
  await page.getByRole("button", { name: "Start over" }).focus();

  const first = addButton(page, 0).or(card(page, 0).getByRole("button", { name: /^Remove from comparison: / }));
  const hidden: string[] = [];
  for (let presses = 0; presses < 60; presses++) {
    await page.keyboard.press("Shift+Tab");
    const isVisible = () => page.evaluate(() => {
      const focused = document.activeElement!;
      const box = focused.getBoundingClientRect();
      const parts = [0.05, 0.25, 0.5, 0.75, 0.95];
      return parts.some((x) => parts.some((y) =>
        focused.contains(document.elementFromPoint(box.left + box.width * x, box.top + box.height * y))));
    });
    // Scrolling to the control can take a moment.
    await expect.poll(isVisible, { timeout: 1000 }).toBe(true).catch(async () => {
      hidden.push(await page.evaluate(() => {
        const focused = document.activeElement!;
        return (focused.closest("label") ?? focused).textContent ?? "";
      }));
    });
    if (await first.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(first).toBeFocused();
  expect(hidden).toEqual([]);
});

test("starting over leaves an empty quiz, also after a reload", async ({ page }) => {
  await openProgramResults(page);
  await addButton(page, 0).click();
  await page.getByRole("button", { name: "Start over" }).click();

  const expectEmptyQuiz = async () => {
    await expect(page.locator(".question-text")).toBeVisible();
    await expect(page.locator(".progress-text")).toContainText(/\b1\b/);
    await expect(page.locator(".option-button.selected")).toHaveCount(0);
    await expect(page.locator(".nav-button.primary")).toBeDisabled();
    await expect(page.getByRole("region", { name: "Compare programs" })).toHaveCount(0);
  };
  await expectEmptyQuiz();
  const keys = ["pendingQuizSave", "quizStarted", "quizProgress"];
  expect(await page.evaluate((names) => names.map((name) => localStorage.getItem(name)), keys)).toEqual([null, null, null]);
  await page.reload();
  await expectEmptyQuiz();
});

test("comparing and exporting work in Romanian", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("unihub.language", "ro"));
  await openProgramResults(page);
  const section = page.getByRole("region", { name: "Compară programe" });
  await expect(section.getByText("Nu ai adăugat încă niciun program.")).toBeVisible();
  const name = await programName(page, 0);
  await addButton(page, 0).click();
  await expect(section.getByRole("article")).toContainText(name);
  await expect(section).toContainText("Nu este o șansă de admitere.");
  await expect(section).not.toContainText(/Unknown|Not verified|Not scored|admission chance/);
  await expectNoPageOverflow(page);

  const claimPackage = await signIn(page);
  await claimPackage();
  const pdf = await download(page, page.getByRole("button", { name: "Descarcă PDF" }));
  expect(pdf.name).toMatch(/^UniHub_comparatie_\d{4}-\d{2}-\d{2}\.pdf$/);
  const text = pdfText(await readPdf(pdf.bytes));
  expect(text).toContain(squash(name));
  expect(text.toLowerCase()).toContain(squash("nu este o șansă de admitere"));

  const excel = await download(page, page.getByRole("button", { name: "Descarcă Excel" }));
  expect(excel.name).toMatch(/^UniHub_programe_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(readXlsx(excel.bytes).map((sheet) => sheet.name)).toEqual(["Programe", "Date și surse", "Despre acest fișier"]);
});
