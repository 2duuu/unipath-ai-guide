/**
 * "My applications" against the real API: from signed out to a deleted application, in both languages
 * (docs/decisions/0021-applications-and-deadlines.md). On desktop the journey uses only the keyboard; on mobile the
 * screen is 360 px wide. All names and dates are invented. And the page "Documents", which takes none yet.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import all from "../src/test/applicationsText.json" with { type: "json" };

const ZONE = "Europe/Bucharest";
test.use({ timezoneId: ZONE });

interface Texts {
  meta: { locale: string };
  nav: { toggleMenu: string; myAccount: string };
  universities: { searchLabel: string; viewDetails: string };
  auth: { login: { signUp: string }; signup: { submit: string } };
  checkout: { confirmPackage: string; confirmUpgrade: string; confirmPayment: string };
}
/** The interface text. The path is a variable, because tsconfig.node.json does not know the "@" imports. */
async function textsIn(language: string): Promise<Texts> {
  const dictionary = `../src/i18n/${language}.ts`;
  return (await import(dictionary))[language];
}
const PROGRAM = "Synthetic Robotics";
const UNIVERSITY = "Example Academy";
const EXAM = "Synthetic exam";

/** The student's calendar day in this many days, as "YYYY-MM-DD". */
const dayIn = (days: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now() + days * 86_400_000);
const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Moves focus with Tab only. */
async function tabTo(target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 300; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

for (const language of ["en", "ro"] as const) {
  test(`a student keeps an application and its date, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const texts = await textsIn(language);
    const own = all[language];
    const loose = (name: keyof typeof own.loose) => new RegExp(own.loose[name], "iu");
    const main = page.locator("body > #root");
    const heading = page.getByRole("heading", { level: 1, name: own.title, exact: true });
    const group = (name: string) => page.getByRole("heading", { name });
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
    const field = (name: keyof typeof own.loose) => page.getByLabel(loose(name)).and(page.locator("input, select, textarea"));

    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const type = async (target: Locator, text: string) => {
      if (isMobile) return target.fill(text);
      await tabTo(target);
      await page.keyboard.type(text);
    };
    const setDate = async (target: Locator, date: string) => {
      const [year, month, day] = date.split("-");
      await type(target, isMobile ? date : `${month}${day}${year}`); // the browser's own language is American English
      await expect(target).toHaveValue(date);
    };

    const problems: string[] = [];
    const questions: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.text().includes("Synthetic")) problems.push(message.text());
    });
    page.on("request", (request) => {
      if (/Synthetic|Example/.test(decodeURIComponent(request.url()))) problems.push(request.url());
    });
    page.on("dialog", (dialog) => {
      questions.push(dialog.message());
      return dialog.accept();
    });
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript((code) => localStorage.setItem("unihub.language", code), language);

    // Signed out: from the page to a new account and back.
    await page.goto("/applications");
    await expect(heading).toBeVisible({ timeout: 5_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await noOverflow(page);
    await press(main.locator("a[href^='/login']:not(nav a)").first());
    await press(page.getByRole("link", { name: texts.auth.login.signUp, exact: true }));
    // The address changes before the page does, and the sign-in page has fields with the same IDs, but none for the e-mail.
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.locator("#email")).toBeVisible();
    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const account = { username, email: `${username}@example.com`, password: "synthetic-pass-1", confirmPassword: "synthetic-pass-1" };
    for (const [id, value] of Object.entries(account)) await type(page.locator(`#${id}`), value);
    await press(button(texts.auth.signup.submit));
    await expect(page).toHaveURL(/\/applications$/);

    // Without the package, then with it.
    await expect(main.locator("a[href='/packages']:not(nav a):not(footer a)").first()).toBeVisible();
    await expect(button(own.addApplication)).toHaveCount(0);
    await noOverflow(page);
    await page.goto("/packages/checkout?package=application_prep&from=free");
    await press(button(new RegExp(`^(${texts.checkout.confirmPackage}|${texts.checkout.confirmUpgrade})$`)));
    const [claimed] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/api/user/claim-package")), press(button(texts.checkout.confirmPayment)),
    ]);
    expect(claimed.ok()).toBe(true);
    await page.goto("/contact");
    // The header has no link of its own to either, only the profile panel has. The mobile menu has the page among the services (0026).
    const profile = language === "en" ? "My profile" : "Profilul meu";
    const profileButton = button(`${profile}: ${username}. ${own.reminders.names[0]}`);
    await expect(profileButton).toBeVisible();
    if (isMobile) {
      await press(button(texts.nav.toggleMenu));
      await expect(page.locator("nav a[href='/documents']")).toBeVisible();
    }
    await expect(page.locator("nav a[href='/account']")).toHaveCount(0);
    await expect(page.locator("nav").getByRole("link", { name: own.title, exact: true })).toHaveCount(isMobile ? 1 : 0);
    if (isMobile) await press(button(texts.nav.toggleMenu));
    await press(profileButton);
    await press(page.getByRole("link", { name: profile, exact: true }));
    await expect(page).toHaveURL(/\/account$/);
    const profileLink = page.getByRole("main").getByRole("link", { name: own.title, exact: true });
    await press(profileLink);
    await expect(heading).toBeVisible();
    await noOverflow(page);
    await press(page.getByRole("main").getByRole("link", { name: texts.nav.myAccount, exact: true }));
    await press(profileLink);
    await expect(heading).toBeVisible();

    // An application and a date.
    await press(button(own.addApplication).first());
    await type(field("program"), PROGRAM);
    await type(field("university"), UNIVERSITY);
    await noOverflow(page);
    await press(page.locator("form").filter({ has: field("program") }).locator("button[type=submit]"));
    await expect(page.getByText(PROGRAM).first()).toBeVisible();
    await press(button(own.addDate).first());
    const application = field("application");
    if (isMobile) await application.selectOption({ index: 1 });
    else {
      await tabTo(application);
      await page.keyboard.type(PROGRAM);
    }
    await expect.poll(() => application.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0].text)).toContain(PROGRAM);
    await type(field("title"), EXAM);
    await setDate(field("date"), dayIn(10));
    await noOverflow(page);
    await press(page.locator("form").filter({ has: field("title") }).locator("button[type=submit]"));

    const left = language === "en" ? "In 10 days" : "Peste 10 zile";
    const item = page.getByRole("listitem").filter({ hasText: EXAM }).filter({ hasText: own.addedByYou });
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(group(own.groups.month)).toBeVisible();
      await expect(item).toContainText(left);
      await expect(item).toContainText(PROGRAM);
      // In the countdown and in the list.
      await expect.poll(() => page.getByText(left).filter({ visible: true }).count()).toBeGreaterThanOrEqual(2);
      await noOverflow(page);
    }

    // The month view: the day is reached and chosen.
    const [year, month, day] = dayIn(10).split("-").map(Number);
    const title = (date: Date) => new RegExp(`^${date.toLocaleDateString(texts.meta.locale, { month: "long", year: "numeric" })}$`, "i");
    const thisMonth = dayIn(0).split("-").map(Number);
    const monthTitle = page.getByText(title(new Date(thisMonth[0], thisMonth[1] - 1, 15))).filter({ visible: true }).first();
    await expect(monthTitle).toBeVisible();
    if (isMobile) expect((await monthTitle.boundingBox())!.y).toBeGreaterThan((await item.boundingBox())!.y);
    if (month !== thisMonth[1]) await press(button(loose("next")));
    await expect(page.getByText(title(new Date(year, month - 1, 15))).filter({ visible: true }).first()).toBeVisible();
    const mentions = page.getByText(EXAM).filter({ visible: true });
    const before = await mentions.count();
    const days = page.locator("button:not(li button)").filter({ hasText: new RegExp(`^\\s*${day}(?!\\d)`) });
    // A day of the month before or after may have the same number: it is the first or the last one.
    const cell = day > 15 ? days.last() : days.first();
    if (isMobile) await cell.click();
    else {
      // Tab reaches the days; between them the arrows may move.
      await cell.focus();
      await page.keyboard.press("Enter");
    }
    await expect.poll(() => mentions.count()).toBeGreaterThan(before);
    await noOverflow(page);

    // Documents have their own page.
    await expect(button(own.upload)).toHaveCount(0);

    // Done, and it stays done.
    const done = item.getByRole("checkbox").or(item.getByRole("switch")).or(item.getByRole("button", { name: loose("done") })).first();
    if (isMobile) await done.click();
    else {
      await tabTo(done);
      await page.keyboard.press("Space");
    }
    await expect(group(own.groups.done)).toBeVisible();
    await expect(group(own.groups.month)).toHaveCount(0);
    await expect(page.getByText(left)).toHaveCount(0);
    await page.reload();
    await expect(group(own.groups.done)).toBeVisible();

    // Deleting the application takes the date with it. The question names one date.
    await press(button(new RegExp(`${own.loose.delete}(?!.*${EXAM}).*${PROGRAM}`, "iu")));
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect.poll(async () => questions.length + (await dialog.count())).toBeGreaterThan(0);
    if (!questions.length) {
      questions.push(await dialog.innerText());
      await press(dialog.getByRole("button", { name: loose("yes") }));
    }
    expect(questions[0]).toMatch(new RegExp(own.dates.one, "iu"));
    await expect(page.getByText(EXAM)).toHaveCount(0);
    await expect(page.getByText(PROGRAM)).toHaveCount(0);
    await page.reload();
    await expect(button(own.addApplication).first()).toBeVisible();
    await expect(page.getByText(EXAM).or(page.getByText(PROGRAM))).toHaveCount(0);
    await noOverflow(page);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Synthetic (Robotics|exam)/);
    expect(problems).toEqual([]);
  });
}

for (const language of ["en", "ro"] as const) {
  test(`the page for documents takes none yet, in ${language}`, async ({ page, isMobile }) => {
    const own = all[language];
    const surprises: string[] = [];
    page.on("filechooser", () => surprises.push("a file dialog"));
    page.on("dialog", (dialog) => {
      surprises.push(dialog.message());
      return dialog.dismiss();
    });
    page.on("pageerror", (error) => surprises.push(error.message));
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript((code) => localStorage.setItem("unihub.language", code), language);
    await page.goto("/documents");
    await expect(page.getByRole("heading", { level: 1, name: own.documents, exact: true })).toBeVisible();
    await noOverflow(page);
    page.on("request", (request) => {
      if (request.method() !== "GET" || request.url().includes("/api/")) surprises.push(request.url());
    });
    const upload = page.getByRole("button", { name: own.upload, exact: true });
    if (isMobile) await upload.click();
    else {
      await tabTo(upload);
      await page.keyboard.press("Enter");
    }
    await expect(page.getByText(own.notAvailable)).toBeVisible();
    await expect(page.locator("input[type=file]")).toHaveCount(0);
    await noOverflow(page);
    expect(surprises).toEqual([]);
  });
}

for (const language of ["en", "ro"] as const) {
  test(`a program from the search is tracked after a confirmation, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const texts = await textsIn(language);
    const own = all[language];
    const track = own.track;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };

    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const account = await page.request.post("/api/auth/register", { data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" } });
    expect(account.ok()).toBe(true);
    const { access_token: token } = await account.json();
    const claimed = await page.request.post("/api/user/claim-package", { data: { package_tier: "application_prep" }, headers: { Authorization: `Bearer ${token}` } });
    expect(claimed.ok()).toBe(true);
    await page.addInitScript(([value, code]) => {
      localStorage.setItem("access_token", value);
      localStorage.setItem("unihub.language", code);
    }, [token, language]);

    // A program of the catalog whose name no other program or university contains.
    type University = { name: string; name_en: string; programs: { id: number; name: string }[] };
    const { universities } = await (await page.request.get("/api/universities")).json() as { universities: University[] };
    const names = universities.flatMap(({ name, name_en, programs }) => [name, name_en, ...programs.map((program) => program.name)]);
    const [university, program] = universities.flatMap((each) => each.programs.map((one) => [each, one] as const))
      .find(([, { name }]) => names.filter((other) => other.toLowerCase().includes(name.toLowerCase())).length === 1)!;

    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") writes.push(new URL(request.url()).pathname);
    });
    await page.goto("/universities");
    const cards = page.locator("h3.font-display");
    await expect(cards).toHaveCount(universities.length);
    await page.getByRole("textbox", { name: texts.universities.searchLabel }).fill(program.name.toUpperCase());
    await expect(cards).toHaveText([university.name]);
    await expect(page.getByText(track.matching)).toBeVisible();
    await noOverflow(page);
    await press(page.getByRole("button", { name: texts.universities.viewDetails }));
    const button = page.getByRole("button", { name: `${track.button}: ${program.name}, ${university.name}`, exact: true });
    await press(button);

    const dialog = page.getByRole("dialog", { name: track.question });
    await expect(dialog).toContainText(track.noDeadline);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await noOverflow(page);
    await expect(dialog.getByLabel(track.date)).toBeFocused();
    // The window takes the focus some milliseconds before it listens for Escape: wait until the page has nothing left to do.
    await page.evaluate(() => new Promise<void>((done) => requestIdleCallback(() => done())));
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();

    await press(button);
    const field = dialog.getByLabel(track.date);
    const confirm = dialog.getByRole("button", { name: track.confirm, exact: true });
    const deadline = dayIn(10);
    if (isMobile) await field.fill(deadline);
    else {
      // Only a part of a date is refused, not left out.
      await tabTo(field);
      await page.keyboard.type("03");
      await press(confirm);
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toBeFocused();
      const [year, month, day] = deadline.split("-");
      await page.keyboard.type(`${month}${day}${year}`);
      await expect(field).toHaveValue(deadline);
    }
    expect(writes).toEqual([]);
    await press(confirm);
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual(["/api/applications", "/api/application-dates"]);
    const link = page.getByRole("main").or(page.locator("#root")).getByRole("listitem").filter({ hasText: program.name }).getByRole("link", { name: own.title, exact: true });
    await expect(link).toBeFocused();
    await press(link);
    await expect(page.getByRole("heading", { level: 1, name: own.title, exact: true })).toBeVisible();
    await page.reload();
    const item = page.getByRole("listitem").filter({ hasText: track.dateTitle });
    await expect(item).toContainText(program.name);
    await expect(item).toContainText(university.name);
    await noOverflow(page);
    expect(errors).toEqual([]);
  });
}

test("the confirmation to track a deadline can be used on a low screen", async ({ page }) => {
  // A phone held sideways, or a laptop's window at 200 %.
  await page.setViewportSize({ width: 640, height: 360 });
  const { track } = all.en;
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const account = await page.request.post("/api/auth/register", { data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" } });
  const { access_token: token } = await account.json();
  await page.request.post("/api/user/claim-package", { data: { package_tier: "application_prep" }, headers: { Authorization: `Bearer ${token}` } });
  await page.addInitScript((value) => localStorage.setItem("access_token", value), token);
  await page.route("**/api/application-dates", (route) => route.fulfill({ status: 500, json: { detail: "Synthetic" } }));
  await page.goto("/universities");
  await page.getByRole("button", { name: (await textsIn("en")).universities.viewDetails }).first().click();
  await page.getByRole("button", { name: new RegExp(`^${track.button}: `) }).first().click();
  const dialog = page.getByRole("dialog", { name: track.question });
  await expect(dialog).toBeVisible();
  const parts = [
    dialog.getByRole("heading", { name: track.question }), dialog.getByLabel(track.date),
    ...[track.confirm, track.cancel, track.close].map((name) => dialog.getByRole("button", { name, exact: true })),
  ];
  const expectReachable = async () => {
    for (const part of parts) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 0.95 });
    }
  };
  await expectReachable();
  // With a message it is higher.
  await dialog.getByLabel(track.date).fill(dayIn(10));
  await dialog.getByRole("button", { name: track.confirm, exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(track.dateFailed);
  await expectReachable();
});
