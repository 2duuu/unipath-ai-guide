/**
 * Student journeys: results or universities list -> comparison page -> export, against the real
 * API and catalog. Names and texts come from docs/contracts.md, "Program comparison and exports"
 * and "Comparison page".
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

/** Chooses an entry of the open picker, whether the entries are buttons or options of the search field. */
async function pickByKeyboard(page: Page, picker: Locator, name: string | RegExp) {
  const button = picker.getByRole("button", { name }).first();
  await expect(button.or(picker.getByRole("option", { name }).first())).toBeVisible();
  if (await button.isVisible()) return byKeyboard(button);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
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
  // The main action on the quick quiz's results starts the full quiz.
  await press(page.locator(".results-actions .action-button.primary").last());
  await expect(page.locator(".question-text")).toBeVisible();
  await finishQuiz(page, press);
  await expect(page.locator(".match-card").nth(3)).toBeVisible(); // enough to pass the limit
}

const card = (page: Page, index: number) => page.locator(".match-card").nth(index);
const programName = (page: Page, index: number) => card(page, index).locator("h3").innerText();
const addButton = (page: Page, index: number) => card(page, index).getByRole("button", { name: /^(Add to comparison|Adaugă la comparație): / });

const slots = (page: Page) => page.getByRole("list", { name: /^(Your selection|Selecția ta)$/ }).getByRole("listitem");
const articles = (page: Page) => page.getByRole("tabpanel").getByRole("article");

/** From the results to the comparison page. */
async function openCompare(page: Page, press = byPointer) {
  await press(page.getByRole("link", { name: /^(Compare programs|Compară programe) \(\d (of|din) [23]\)$/ }));
  await expect(page).toHaveURL(/\/compare$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Compare|Compară)$/);
}
async function backToResults(page: Page, press = byPointer) {
  await press(page.getByRole("link", { name: "Back to your results" }));
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(card(page, 0)).toBeVisible();
}

/** On a narrow screen the articles scroll with the keyboard inside their group, and the page does not. */
async function expectScrollableArticles(page: Page) {
  const scroller = articles(page).first().locator("xpath=ancestor::*[@tabindex='0'][1]");
  await scroller.focus();
  await expect(scroller).toBeFocused();
  expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await articles(page).last().scrollIntoViewIfNeeded();
  await expect(articles(page).last()).toBeInViewport();
}

/** What the third place and the message about the limit say to a student without a package (docs/decisions/0040-two-packages.md). */
const THIRD_PLACE = "3 at a time with Prepare to Apply";

const PASSWORD = "synthetic-password-1";
async function createAccount(page: Page) {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const response = await page.request.post("/api/auth/register", {
    data: { username, email: `${username}@example.com`, password: PASSWORD },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { access_token } = await response.json();
  return { username, access_token: String(access_token) };
}

/** Fills in the open login page. */
async function logIn(page: Page, username: string, press = byPointer) {
  await expect(page).toHaveURL(/\/login/);
  for (const [field, value] of [["#username", username], ["#password", PASSWORD]]) {
    await tabTo(page.locator(field));
    await page.keyboard.type(value);
  }
  await press(page.locator("form button[type=submit]"));
  await expect(page).not.toHaveURL(/\/login/);
}

/** The link to sign in, which a signed-out student gets after a click on a download (docs/decisions/0040-two-packages.md). */
const signInLink = (page: Page) => page.getByRole("tabpanel").getByRole("alert").getByRole("link", { name: /^(Sign in|Autentifică-te)$/ });
const excelButton = (page: Page) => page.getByRole("button", { name: /^(Download|Descarcă) Excel$/ });

/**
 * Creates an account without a package and signs in on the comparison page, through a download. The student is back
 * there afterwards. A sign-in in another tab would not count in this one.
 */
async function signIn(page: Page, press = byPointer) {
  await press(excelButton(page));
  await signInWith(page, signInLink(page), press);
}
/** The same, with this link on the page. */
async function signInWith(page: Page, link: Locator, press = byPointer) {
  const { username } = await createAccount(page);
  await press(link);
  await logIn(page, username, press);
  await expect(page).toHaveURL(/\/compare$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
}
/** Signs in a student with the package Prepare to Apply, who compares three at a time, before the page opens. */
async function startWithPackage(page: Page) {
  const { access_token } = await createAccount(page);
  const claimed = await page.request.post("/api/user/claim-package", {
    data: { package_tier: "application_prep" }, headers: { Authorization: `Bearer ${access_token}` },
  });
  expect(claimed.ok(), await claimed.text()).toBe(true);
  await page.evaluate((token) => localStorage.setItem("access_token", token), access_token);
}

/** Counts the two chosen programs as one of the free comparisons, and expects that it was not done before. */
async function pressCompare(page: Page, press = byPointer) {
  await expect(articles(page)).toHaveCount(0);
  await press(page.getByRole("tabpanel").getByRole("button", { name: "Compare these 2 programs", exact: true }));
  await expect(articles(page)).toHaveCount(2);
}

/** The parts of the index in an article that have points. */
const partsWithPoints = (article: Locator) => article.locator("li").filter({ hasText: /\d\s*\/\s*\d/ });
async function download(page: Page, button: Locator, press = byPointer) {
  const [file] = await Promise.all([page.waitForEvent("download"), press(button)]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(await file.path())) };
}

const expectNoPageOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
});

test("a student chooses two programs signed out, signs in, compares them with all points and exports them without a package", async ({ page, isMobile }) => {
  test.slow();
  await openProgramResults(page);
  const names: string[] = [];
  const scores: string[] = [];
  for (const index of [0, 1, 2, 3]) {
    names.push(await programName(page, index));
    scores.push(await card(page, index).locator(".score-circle").innerText());
  }
  for (const index of [0, 1, 2]) await addButton(page, index).click();
  await expect(page.getByRole("alert")).toContainText("You can compare up to 2 programs.");
  await expect(page.getByRole("alert").getByRole("link", { name: THIRD_PLACE, exact: true })).toHaveAttribute("href", "/packages");
  await expectNoPageOverflow(page);
  await page.getByRole("button", { name: "Keep my selection" }).click();
  await expect(page.locator(".quiz-container").locator("a[href='/packages']")).toHaveCount(0);
  await expectNoPageOverflow(page);

  await openCompare(page);
  const panel = page.getByRole("tabpanel");
  const pdf = page.getByRole("button", { name: "Download PDF" });
  const excel = excelButton(page);
  const expectComplete = async () => {
    await expect(articles(page)).toHaveCount(2);
    for (const article of await articles(page).all()) expect(await partsWithPoints(article).count()).toBeGreaterThan(1);
    for (const button of [pdf, excel]) await expect(button).toBeVisible();
    await expect(panel.locator("a[href^='/packages']")).toHaveCount(2); // the third place, and the limit of the PDF
    await expect(panel).toContainText("The PDF is free for 2 programs.");
    await expect(page.getByRole("group", { name: "Programs in the PDF" }).getByRole("checkbox", { checked: false }).first()).toBeDisabled();
    await expect(slots(page).nth(2).getByRole("link", { name: THIRD_PLACE, exact: true })).toBeVisible();
    await expect(slots(page).nth(2).getByRole("button")).toHaveCount(0);
    await expect(panel).not.toContainText(/Choose Confidently|full comparison/);
    await expectNoPageOverflow(page);
  };
  await expect(panel).toContainText("To compare 2 programs, sign in or create a free account. You get 5 free comparisons.");
  await expect(articles(page)).toHaveCount(0);
  await expectNoPageOverflow(page);
  await signInWith(page, panel.getByRole("link", { name: "Sign in", exact: true }), byKeyboard);
  await expect(panel).toContainText("This uses 1 of your 5 free comparisons. Left: 5.");
  await expectNoPageOverflow(page);
  await pressCompare(page, byKeyboard);
  await expectComplete();
  await expect(panel).toContainText("Your comparisons (1 of 5)");
  await expect(signInLink(page)).toHaveCount(0);
  for (const index of [0, 1]) {
    expect(await partsWithPoints(articles(page).nth(index)).count()).toBeGreaterThan(1);
    await expect(articles(page).nth(index)).toContainText(names[index]);
    await expect(articles(page).nth(index)).toContainText(scores[index]);
    await expect(articles(page).nth(index).getByText("Unknown", { exact: true }).first()).toBeVisible(); // tuition, at least
  }
  const total = Number(/\b\d+ of (\d+)\b/.exec(await articles(page).first().innerText())?.[1]);
  expect(total).toBeGreaterThanOrEqual(4);
  await expectNoPageOverflow(page);
  if (isMobile) await expectScrollableArticles(page);

  const document = await download(page, pdf);
  expect(document.name).toMatch(/^UniHub_comparison_\d{4}-\d{2}-\d{2}\.pdf$/);
  const pages = await readPdf(document.bytes);
  const text = pdfText(pages);
  for (const name of names.slice(0, 2)) expect(text).toContain(squash(name));
  expect(pdfWords(pages).match(new RegExp(`\\b\\d+ of ${total}\\b`, "g"))?.length).toBeGreaterThanOrEqual(2);

  await expect(panel).toContainText("Your comparisons (1 of 5)"); // the PDF of a counted pair does not count again

  const workbook = await download(page, excel);
  expect(workbook.name).toMatch(/^UniHub_programs_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const [programs] = readXlsx(workbook.bytes);
  // The first two rows are the title and the header.
  const rows = programs.rows.slice(2).map(([rank, program, , university]) => {
    const [name, mark] = String(program).split("\n");
    return { rank: Number(rank), name, mark, university: String(university) };
  });
  // Every matched program with its overall rank, by university: the one with the best match first.
  expect(rows.map(({ rank }) => rank).sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, index) => index + 1));
  const best = (university: string) => Math.min(...rows.filter((row) => row.university === university).map(({ rank }) => rank));
  expect(rows).toEqual([...rows].sort((a, b) => best(a.university) - best(b.university) || a.rank - b.rank));
  expect(new Set(rows.map(({ university }) => university)).size).toBeLessThan(rows.length); // some share a university
  for (const name of names) expect(rows.map((row) => row.name)).toContain(name);
  // Only the best of the two compared programs is marked.
  const compared = rows.filter(({ name }) => names.slice(0, 2).includes(name));
  const marked = rows.filter(({ mark }) => mark);
  expect(marked.map(({ mark }) => mark)).toEqual(["★ Best match of the programs you compared"]);
  expect(names.slice(0, 2)).toContain(marked[0].name);
  expect(marked[0].rank).toBe(Math.min(...compared.map(({ rank }) => rank)));
  expect(page.url()).toMatch(/\/compare$/);

  // Everything is still there on the results.
  await backToResults(page);
  await expect(page.getByRole("link", { name: "Compare programs (2 of 2)" })).toBeVisible();
});

test("a student who creates an account from the comparison keeps the quiz and the comparison", async ({ page }) => {
  test.slow();
  await openProgramResults(page);
  const names = [await programName(page, 2), await programName(page, 0)];
  const shown = await page.locator(".match-card").count();
  await addButton(page, 2).click();
  await addButton(page, 0).click();
  await openCompare(page);
  await excelButton(page).click();
  await signInLink(page).click();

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

  await expect(page).toHaveURL(/\/compare$/);
  const heading = page.getByRole("heading", { level: 1, name: "Compare" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await pressCompare(page);
  for (const [position, name] of names.entries()) await expect(articles(page).nth(position)).toContainText(name);

  const token = await page.evaluate(() => localStorage.getItem("access_token"));
  const saved = await page.request.get("/api/quiz/attempts", { headers: { Authorization: `Bearer ${token}` } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const { quiz_attempts: attempts } = await saved.json();
  // Both quizzes, the latest first.
  expect(attempts.map(({ quiz_type }: { quiz_type: string }) => quiz_type)).toEqual(["extended", "initial"]);
  expect(attempts[0]).toMatchObject({ quiz_type: "extended", main_match: names[1] });
  expect(attempts[0].matched_universities).toHaveLength(shown);
  expect(await page.evaluate(() => localStorage.getItem("pendingQuizSave"))).toBeNull();

  await backToResults(page);
  await expect(page.locator(".match-card")).toHaveCount(shown);

  // The saved results are there when the site is opened again, and their files need no package.
  await page.goto("/compare");
  for (const name of names) await page.getByRole("group", { name: "Programs in the PDF" }).getByRole("checkbox", { name }).first().check();
  const pdf = await download(page, page.getByRole("button", { name: "Download PDF" }));
  const text = pdfText(await readPdf(pdf.bytes));
  for (const name of names) expect(text).toContain(squash(name));
});

test("the whole journey works with the keyboard alone, with a package", async ({ page }) => {
  test.slow();
  await startWithPackage(page);
  await openProgramResults(page, byKeyboard);
  const names = await Promise.all([0, 1, 2, 3].map((index) => programName(page, index)));
  for (const index of [0, 1, 2, 3]) await byKeyboard(addButton(page, index));

  const alert = page.getByRole("alert");
  await expect(alert).toBeFocused();
  await byKeyboard(alert.getByRole("button", { name: /^Replace / }).nth(1));
  await openCompare(page, byKeyboard);
  for (const [position, index] of [0, 3, 2].entries()) await expect(articles(page).nth(position)).toContainText(names[index]);

  await byKeyboard(slots(page).first().getByRole("button", { name: /^Remove from comparison: / }));
  await expect(articles(page)).toHaveCount(2);
  const empty = slots(page).nth(2).getByRole("button", { name: "Add a program" });
  await expect(empty).toBeFocused();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Choose a program" });
  await tabTo(picker.getByLabel("Search by name"));
  // The list reacts first: within a few milliseconds of opening, sooner than anyone can press it, Escape is ignored.
  await page.keyboard.type("zzzz");
  await expect(picker).toContainText("Nothing matches your search.");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(empty).toBeFocused();
  await page.keyboard.press("Enter");
  await tabTo(picker.getByLabel("Search by name"));
  await page.keyboard.type(names[1]);
  await pickByKeyboard(page, picker, names[1]);
  await expect(slots(page).nth(2).getByRole("button", { name: `Change: ${names[1]}` })).toBeFocused();
  await expect(articles(page).nth(2)).toContainText(names[1]);

  const tab = page.getByRole("tab", { name: "Programs" });
  await page.keyboard.press("Shift+Tab");
  await tabTo(tab);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter"); // for tabs that open only on request
  await expect(page).toHaveURL(/\/compare\?tab=universities$/);
  await byKeyboard(slots(page).first().getByRole("button", { name: "Add a university" }));
  const universities = page.getByRole("dialog", { name: "Choose a university" });
  await tabTo(universities.getByLabel("Search by name"));
  await page.keyboard.type("babes");
  await pickByKeyboard(page, universities, /Babe[sș]/);
  await expect(slots(page).first().getByRole("button", { name: /^Change: .*Babe[sș]/ })).toBeFocused();
  await expect(articles(page)).toContainText(/Babe[sș]/);
  await tabTo(page.getByRole("tab", { name: "Universities" }));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/compare$/);

  await expect(articles(page)).toHaveCount(3);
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

// WCAG 2.2, 2.4.11: the fixed page header must not cover the focus.
test("tabbing backwards never hides the focused control", async ({ page }) => {
  test.slow();
  /** Tabs backwards from one control to another and names every control that was hidden. */
  const hiddenBetween = async (last: Locator, first: Locator) => {
    await last.focus();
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
    return hidden;
  };

  await startWithPackage(page);
  await openProgramResults(page);
  for (const index of [0, 1, 2]) await addButton(page, index).click();
  const firstOnCard = card(page, 0).getByRole("button", { name: /^Remove from comparison: / });
  expect(await hiddenBetween(page.getByRole("button", { name: "Start over" }), firstOnCard)).toEqual([]);
  await openCompare(page);
  const firstInSlot = slots(page).first().getByRole("button").first();
  expect(await hiddenBetween(page.getByRole("button", { name: "Download Excel" }), firstInSlot)).toEqual([]);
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
    await expect(page.getByRole("link", { name: /^Compare programs/ })).toHaveCount(0);
  };
  await expectEmptyQuiz();
  const keys = ["quizStarted", "quizProgress"];
  expect(await page.evaluate((names) => names.map((name) => localStorage.getItem(name)), keys)).toEqual([null, null]);
  await page.reload();
  await expectEmptyQuiz();
  await page.goto("/compare");
  await expect(page.getByRole("tabpanel")).toContainText("Take the full quiz to compare the programs that match you.");
});

test("signed out, the comparison survives a reload until the student starts over", async ({ page }) => {
  test.slow();
  await openProgramResults(page);
  const name = await programName(page, 0);
  await expect(page.locator(".quiz-container")).toContainText("Sign in or create an account and this quiz is saved in it.");
  await openCompare(page);
  await page.reload();
  const panel = page.getByRole("tabpanel");
  await expect(panel).toContainText("These results stay in this tab until you close it.");
  await slots(page).first().getByRole("button", { name: "Add a program" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a program" });
  await picker.getByLabel("Search by name").fill(name);
  await picker.getByRole("button", { name }).or(picker.getByRole("option", { name })).first().click();
  await expect(articles(page)).toHaveCount(1);
  await expect(articles(page)).toContainText(name);
  await expectNoPageOverflow(page);
  expect(await page.evaluate(() => Object.keys(localStorage))).not.toContain("comparisonResults");

  await page.goto("/quiz");
  await expect(page.locator(".quiz-container")).toContainText("You already have results.");
  await finishQuiz(page, byPointer);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator(".question-text")).toBeVisible();
  await page.goto("/compare");
  await expect(panel).toContainText("Take the full quiz to compare the programs that match you.");
  await page.reload();
  await expect(panel).toContainText("Take the full quiz to compare the programs that match you.");
});

test("signed in, the comparison is there on another device without the quiz, until it is deleted", async ({ page, browser }) => {
  test.slow();
  const { username, access_token } = await createAccount(page);
  await page.evaluate((token) => localStorage.setItem("access_token", token), access_token);
  await openProgramResults(page);
  const name = await programName(page, 0);
  await expect(page.locator(".quiz-container")).toContainText("This quiz is saved in your account.");
  await openCompare(page);
  await expect(page.getByRole("tabpanel")).toContainText("Saved in your account on");

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/login");
  await other.locator("#username").fill(username);
  await other.locator("#password").fill(PASSWORD);
  await other.locator("form button[type=submit]").click();
  await expect(other).not.toHaveURL(/\/login/);
  await other.goto("/compare");
  await slots(other).first().getByRole("button", { name: "Add a program" }).click();
  const picker = other.getByRole("dialog", { name: "Choose a program" });
  await picker.getByLabel("Search by name").fill(name);
  await picker.getByRole("button", { name }).or(picker.getByRole("option", { name })).first().click();
  await expect(articles(other)).toContainText(name);
  // The newly signed results work in a download.
  const excel = await download(other, other.getByRole("button", { name: "Download Excel" }));
  expect(readXlsx(excel.bytes)[0].rows.slice(2).map((row) => String(row[1]).split("\n")[0])).toContain(name);

  other.on("dialog", (dialog) => dialog.accept());
  await other.getByRole("button", { name: "Delete these results" }).click();
  await expect(other.getByRole("tabpanel")).toContainText("Take the full quiz to compare the programs that match you.");
  await other.reload();
  await expect(other.getByRole("tabpanel")).toContainText("Take the full quiz to compare the programs that match you.");
  await context.close();
});

test("two students in two tabs of one browser each keep their own quiz", async ({ page, context }) => {
  test.slow();
  const [first, second] = [await createAccount(page), await createAccount(page)];
  await page.goto("/login");
  await logIn(page, first.username);
  await page.goto("/quiz");
  await expect(page.locator(".question-text")).toBeVisible();

  // Meanwhile someone else signs in in another tab.
  const other = await context.newPage();
  await other.goto("/login");
  await logIn(other, second.username);
  await other.goto("/compare");
  await expect(other.getByRole("tabpanel")).toContainText("Take the full quiz to compare the programs that match you.");

  await finishQuiz(page, byPointer);
  await page.locator(".results-actions .action-button.primary").last().click();
  await expect(page.locator(".question-text")).toBeVisible();
  await finishQuiz(page, byPointer);
  await expect(page.locator(".quiz-container")).toContainText("This quiz is saved in your account.");
  await openCompare(page);
  await expect(page.getByRole("tabpanel")).toContainText("Saved in your account on");

  const saved = async (token: string) => {
    const get = async (path: string) =>
      (await page.request.get(`/api/quiz/${path}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const [{ quiz_attempts }, { quiz_results }, { comparison }] = await Promise.all(["attempts", "results", "latest-results"].map(get));
    return { attempts: quiz_attempts.map((quiz: { quiz_type: string }) => quiz.quiz_type), results: quiz_results.length, hasComparison: comparison !== null };
  };
  expect(await saved(second.access_token)).toEqual({ attempts: [], results: 0, hasComparison: false });
  expect(await saved(first.access_token)).toEqual({ attempts: ["extended", "initial"], results: 1, hasComparison: true });

  // The other tab still belongs to the second student.
  await other.reload();
  await expect(other.getByRole("tabpanel")).toContainText("Take the full quiz to compare the programs that match you.");
});

test("signing out in one tab signs out the other, also when someone else signs in right after", async ({ page, context }) => {
  const [first, second] = [await createAccount(page), await createAccount(page)];
  await page.goto("/login");
  await logIn(page, first.username);
  await page.goto("/quiz");
  await expect(page.locator(".question-text")).toBeVisible();

  const other = await context.newPage();
  await other.goto("/account");
  await other.getByRole("button", { name: "Log out" }).click();
  await expect.poll(() => other.evaluate(() => localStorage.getItem("access_token"))).toBeNull();
  await other.goto("/login");
  await logIn(other, second.username);

  await finishQuiz(page, byPointer);
  await expect(page.locator(".quiz-container")).toContainText("Sign in or create an account and this quiz is saved in it.");
  for (const { access_token } of [first, second]) {
    for (const list of ["attempts", "results"]) {
      const reply = await page.request.get(`/api/quiz/${list}`, { headers: { Authorization: `Bearer ${access_token}` } });
      expect(await reply.json()).toEqual({ [`quiz_${list}`]: [] });
    }
  }
});

test("leaving a page while the sign-in is being checked does not sign the student out", async ({ page }) => {
  const { username } = await createAccount(page);
  await page.goto("/login");
  await logIn(page, username);

  // The first check never gets an answer, as on a slow connection.
  let checks = 0;
  await page.route("**/api/auth/me", async (route) => {
    checks += 1;
    if (checks > 1) await route.continue();
  });
  await page.goto("/");
  await expect.poll(() => checks).toBe(1);
  await page.goto("/account");
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
  expect(checks).toBe(2);
  expect(await page.evaluate(() => localStorage.getItem("access_token"))).not.toBeNull();
});

test("comparing and exporting work in Romanian", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("unihub.language", "ro"));
  await openProgramResults(page);
  const name = await programName(page, 0);
  await addButton(page, 0).click();
  await openCompare(page);
  await expect(articles(page)).toContainText(name);
  const main = page.locator("body");
  await expect(main).toContainText("Nu este o șansă de admitere.");
  await expect(main).not.toContainText(/Unknown|Not verified|Not scored|admission chance/);
  await expect(slots(page).nth(1).getByRole("button", { name: "Adaugă un program" })).toBeVisible();
  await expectNoPageOverflow(page);

  await signIn(page);
  const pdf = await download(page, page.getByRole("button", { name: "Descarcă PDF" }));
  expect(pdf.name).toMatch(/^UniHub_comparatie_\d{4}-\d{2}-\d{2}\.pdf$/);
  const text = pdfText(await readPdf(pdf.bytes));
  expect(text).toContain(squash(name));
  expect(text.toLowerCase()).toContain(squash("nu este o șansă de admitere"));

  const excel = await download(page, page.getByRole("button", { name: "Descarcă Excel" }));
  expect(excel.name).toMatch(/^UniHub_programe_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(readXlsx(excel.bytes).map((sheet) => sheet.name)).toEqual(["Programe", "Date și surse", "Despre acest fișier"]);
});

test("the download buttons line up, in English and in Romanian", async ({ page, isMobile }) => {
  test.slow();
  await openProgramResults(page);
  for (const index of [0, 1]) await addButton(page, index).click();
  await openCompare(page);

  for (const language of ["en", "ro"]) {
    if (language === "ro") {
      // The results stay in this tab after a reload.
      await page.evaluate(() => localStorage.setItem("unihub.language", "ro"));
      await page.reload();
    }
    const [pdfName, excelName, hintText] = language === "en"
      ? ["Download PDF", "Download Excel", /^The Excel file has /]
      : ["Descarcă PDF", "Descarcă Excel", /^Fișierul Excel conține /];
    const box = async (target: Locator) => {
      await expect(target).toBeVisible();
      return (await target.boundingBox())!;
    };
    const pdf = await box(page.getByRole("button", { name: pdfName, exact: true }));
    const excel = await box(page.getByRole("button", { name: excelName, exact: true }));
    const hint = await box(page.getByRole("tabpanel").getByText(hintText));
    /** At most 1 pixel apart. */
    const expectSame = (actual: number, expected: number, what: string) =>
      expect.soft(Math.abs(actual - expected), `${language}: ${what}, pixels apart`).toBeLessThanOrEqual(1);

    if (isMobile) {
      expect.soft(excel.y, `${language}: Excel is below PDF`).toBeGreaterThanOrEqual(pdf.y + pdf.height);
      expectSame(excel.x, pdf.x, "left edges");
      expectSame(excel.width, pdf.width, "widths");
    } else {
      expect.soft(pdf.x + pdf.width, `${language}: PDF is left of Excel`).toBeLessThanOrEqual(excel.x);
      expectSame(excel.y, pdf.y, "tops");
      expectSame(excel.y + excel.height, pdf.y + pdf.height, "bottoms");
    }
    const gap = excel.y - (hint.y + hint.height);
    expect.soft(gap, `${language}: gap between the hint and Excel`).toBeGreaterThanOrEqual(0);
    expect.soft(gap, `${language}: gap between the hint and Excel`).toBeLessThan(24);
  }
});

test("a student with a package compares three universities from the list without taking the quiz", async ({ page, isMobile }) => {
  await startWithPackage(page);
  await page.goto("/universities");
  const names = page.locator("h3.font-display");
  await expect(names.first()).toBeVisible();
  const add = page.getByRole("button", { name: /^Add to comparison: / });
  const added: string[] = [];
  for (let index = 0; index < 4; index++) {
    // The first one not added yet, because an added one has another button.
    added.push((await add.first().getAttribute("aria-label") ?? await add.first().innerText()).replace("Add to comparison: ", ""));
    await add.first().click();
    // The limit is 2 until the site knows the package.
    if (index === 0) await expect(page.getByRole("link", { name: "Compare universities (1 of 3)" })).toBeVisible();
  }
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("You can compare up to 3 universities.");
  await alert.getByRole("button", { name: `Replace ${added[1]}` }).click();
  await expectNoPageOverflow(page);
  await page.getByRole("link", { name: "Compare universities (3 of 3)" }).click();

  await expect(page).toHaveURL(/\/compare\?tab=universities$/);
  await expect(articles(page)).toHaveCount(3);
  for (const [position, name] of [added[0], added[3], added[2]].entries()) {
    const article = articles(page).nth(position);
    await expect(article).toContainText(name);
    await expect(article).toContainText("Take the full quiz to see your matches here.");
    await expect(article).toContainText("Tuition per year (EUR)");
    await expect(article.getByText("Unknown", { exact: true }).first()).toBeVisible();
    await expect(article).not.toContainText(/acceptance|rank|Preference match index/i);
  }
  await expectNoPageOverflow(page);
  if (isMobile) await expectScrollableArticles(page);

  await slots(page).first().getByRole("button", { name: `Change: ${added[0]}` }).click();
  const picker = page.getByRole("dialog", { name: "Choose a university" });
  await expectNoPageOverflow(page);
  await picker.getByLabel("Search by name").fill("babes");
  await picker.getByRole("button", { name: /Babe[sș]/ }).or(picker.getByRole("option", { name: /Babe[sș]/ })).first().click();
  await expect(picker).toHaveCount(0);
  await expect(articles(page).first()).toContainText(/Babe[sș]/);

  await page.reload();
  await expect(slots(page).getByRole("button", { name: "Add a university" })).toHaveCount(3);
});

test("the bar in the universities list does not block the cards beside its link", async ({ page }) => {
  await page.goto("/universities");
  const add = page.getByRole("button", { name: /^Add to comparison: / });
  await add.first().click();
  const link = page.getByRole("link", { name: "Compare universities (1 of 2)" });
  const button = add.nth(8);
  // Scroll until the button is level with the link, which covers only its middle or nothing of it.
  await expect(async () => {
    const [at, bar] = [(await button.boundingBox())!, (await link.boundingBox())!];
    await page.mouse.wheel(0, at.y - bar.y);
    await page.waitForTimeout(200);
    expect(Math.abs((await button.boundingBox())!.y - bar.y)).toBeLessThan(5);
  }).toPass({ timeout: 10_000 });
  const { x, y, height } = (await button.boundingBox())!;
  expect(x + 12).toBeLessThan((await link.boundingBox())!.x);
  await page.mouse.click(x + 12, y + height / 2);
  await expect(page.getByRole("link", { name: "Compare universities (2 of 2)" })).toBeVisible();
});

/** Scrolls down, follows a header link to the page that is already open, and expects only a scroll to the top. */
async function expectOnlyScrollsUp(page: Page, isMobile: boolean, link: string, inMenu = true) {
  const header = page.getByRole("navigation").first();
  const menu = header.getByRole("button", { name: "Toggle navigation menu" });
  const scrolled = () => page.evaluate(() => Math.round(window.scrollY));
  const url = page.url();
  await expect(async () => {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(100);
    expect(await scrolled()).toBeGreaterThan(100);
  }).toPass({ timeout: 10_000 });
  if (isMobile && inMenu) {
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
  }

  let pageLoads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) pageLoads++;
  });
  await header.getByRole("link", { name: link, exact: true }).click();
  await page.waitForTimeout(500); // a reload would have started by now
  expect(pageLoads, "times the site was loaded again").toBe(0);
  await expect.poll(scrolled).toBe(0);
  expect(page.url()).toBe(url);
  if (isMobile) await expect(menu).toHaveAttribute("aria-expanded", "false");
}

test("the header link to the open universities list scrolls up and keeps the comparison", async ({ page, isMobile }) => {
  await page.goto("/universities");
  await page.getByRole("button", { name: /^Add to comparison: / }).first().click();
  const compare = page.getByRole("link", { name: "Compare universities (1 of 2)" });
  await expect(compare).toBeVisible();
  await expectOnlyScrollsUp(page, isMobile, "Universities");
  await expect(compare).toBeVisible();
});

test("the header link to the open quiz scrolls up and keeps the results", async ({ page, isMobile }) => {
  await page.goto("/quiz");
  await expect(page.locator(".question-text")).toBeVisible();
  await finishQuiz(page, byPointer);
  const first = await programName(page, 0);
  await expectOnlyScrollsUp(page, isMobile, "Start quiz");
  expect(await programName(page, 0)).toBe(first);
});

test("the logo on the open home page scrolls up", async ({ page, isMobile }) => {
  await page.goto("/");
  await expectOnlyScrollsUp(page, isMobile, "UniHub", false);
});

/** Opens the signed-in student's mobile menu and returns its last link and its last entry, a service that is coming soon (0026). */
async function openMobileMenu(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  const { access_token } = await createAccount(page);
  await page.evaluate((token) => localStorage.setItem("access_token", token), access_token);
  await page.goto("/universities");
  const header = page.getByRole("navigation").first();
  const toggle = header.getByRole("button", { name: "Toggle navigation menu" });
  await toggle.click();
  await expect(header.getByRole("link", { name: "Compare programs", exact: true })).toBeVisible();
  await expect(header.getByRole("link", { name: "Free", exact: true })).toBeVisible();
  await expect(header.getByRole("link").last()).toHaveAccessibleName("CV and letter training. Included in Prepare to Apply");
  await page.waitForTimeout(400); // the menu opens with a short animation
  return {
    header,
    toggle,
    link: header.getByRole("link", { name: "CV and letter training. Included in Prepare to Apply", exact: true }),
    last: header.getByText("Counselling").filter({ visible: true }).first(),
  };
}

const SIDEWAYS_PHONE = { width: 640, height: 360 };

test("on a short screen the mobile menu scrolls to its last entry", async ({ page }) => {
  const { header, link, last } = await openMobileMenu(page, SIDEWAYS_PHONE);
  const { y, height } = (await header.boundingBox())!;
  expect.soft(y + height, "bottom of the open menu").toBeLessThanOrEqual(SIDEWAYS_PHONE.height);

  // Scroll with the pointer over the menu, as a finger or a wheel does. The page stays where it is.
  await header.getByRole("link", { name: "Home", exact: true }).hover();
  await page.mouse.wheel(0, 1000);
  await expect(last).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await link.click();
  await expect(page).toHaveURL(/\/cv-and-letter-training$/);
});

test("on a short screen the keyboard reaches the last link of the mobile menu", async ({ page }) => {
  const { toggle, link } = await openMobileMenu(page, SIDEWAYS_PHONE);
  await toggle.focus();
  await tabTo(link);
  await expect(link).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/cv-and-letter-training$/);
});

test("on a tall phone every link of the mobile menu shows without scrolling", async ({ page }) => {
  const { link } = await openMobileMenu(page, { width: 412, height: 839 });
  await expect(link).toBeInViewport({ ratio: 0.99 });
});
