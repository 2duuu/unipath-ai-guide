/**
 * The bell in the header and the link to Google Calendar against the real API, in both languages
 * (docs/decisions/0022-reminders-and-google-calendar.md; the bell is part of the profile button, 0025). On desktop the bell is used with the keyboard alone; on mobile
 * the screen is 360 px wide and the menu stays closed. All names and dates are invented.
 * Google is never reached: its address is answered here.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import all from "../src/test/applicationsText.json" with { type: "json" };

const ZONE = "Europe/Bucharest";
test.use({ timezoneId: ZONE });

const EXAM = "Synthetic exam";
const VISIT = "Synthetic visit";
/** The student's calendar day in this many days, as "YYYY-MM-DD". */
const dayIn = (days: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now() + days * 86_400_000);
const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Moves focus with Tab only. */
async function tabTo(target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 100; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

/** A new account with the package, an exam in 5 days and a visit in 20, signed in on every page of this test. Returns its username. */
async function signIn(page: Page) {
  // Without digits, because the button shows it beside the number of dates.
  const username = `synthetic_${`${Date.now()}${Math.floor(Math.random() * 1000)}`.replace(/\d/g, (digit) => "abcdefghij"[Number(digit)])}`;
  const send = async (path: string, data: object, token?: string) => {
    const response = await page.request.post(path, { data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
    return response.json();
  };
  const { access_token: token } = await send("/api/auth/register", { username, email: `${username}@example.com`, password: "synthetic-pass-1" });
  await send("/api/user/claim-package", { package_tier: "application_prep" }, token);
  const { id } = await send("/api/applications", { program_name: "Synthetic Robotics", university_name: "Example Academy" }, token);
  await send("/api/application-dates", { application_id: id, title: EXAM, date: dayIn(5) }, token);
  await send("/api/application-dates", { title: VISIT, date: dayIn(20), time: "09:30", time_zone: ZONE }, token);
  await page.addInitScript((value) => localStorage.setItem("access_token", value), token);
  return username;
}

for (const language of ["en", "ro"] as const) {
  test(`the bell shows a date and the link to Google Calendar has it, in ${language}`, async ({ page, isMobile }) => {
    const own = all[language];
    const { names, choices, none, remindMe, title, google, googleHint } = own.reminders;
    const profile = language === "en" ? "My profile" : "Profilul meu";
    const bell = (name: string) => page.getByRole("button", { name: `${profile}: ${username}. ${name}`, exact: true }).filter({ visible: true });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    const toGoogle: { address: string; referrer: string | undefined }[] = [];
    await page.context().route(/^https?:\/\/([^/]*\.)?google\.com\//, (route) => {
      toGoogle.push({ address: route.request().url(), referrer: route.request().headers().referer });
      return route.fulfill({ contentType: "text/html", body: "<title>Synthetic answer</title>" });
    });
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    const username = await signIn(page);
    await page.addInitScript((code) => localStorage.setItem("unihub.language", code), language);

    // On any page, without opening a menu, and also at a width where a computer shows the menu button.
    await page.goto("/contact");
    for (const width of isMobile ? [360] : [900, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      await expect(bell(names[1])).toHaveCount(1);
      await expect(bell(names[1])).toBeInViewport({ ratio: 1 });
      await expect(bell(names[1])).toContainText("1");
      await noOverflow(page);
    }

    const heading = page.getByRole("heading", { name: title, exact: true });
    // The smallest element with the heading, the sentence and the link.
    const panel = page.locator("*").filter({ has: heading }).filter({ hasText: own.reminders.onlyHere })
      .filter({ has: page.getByRole("link", { name: own.title, exact: true }) }).last();
    await press(bell(names[1]));
    await expect(heading).toBeVisible();
    await expect(page.getByText(EXAM)).toBeVisible();
    await expect(page.getByText(language === "en" ? "In 5 days" : "Peste 5 zile")).toBeVisible();
    await expect(page.getByText(VISIT)).toHaveCount(0);
    await noOverflow(page);
    // The whole panel fits next to the edges of the screen.
    for (const part of [heading, page.getByText(own.reminders.onlyHere)]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 1 });
    }

    // Three days before: nothing is left, now and after a reload.
    const list = page.getByRole("combobox", { name: remindMe });
    const choice = page.getByRole("radio", { name: choices[3], exact: true }).or(page.getByRole("button", { name: choices[3], exact: true }));
    const saved = page.waitForResponse((response) => response.url().endsWith("/api/application-settings"));
    if (await list.count()) await list.selectOption({ label: choices[3] });
    else if (isMobile) await page.getByText(choices[3], { exact: true }).click();
    else {
      // Between radio buttons the arrows move, and each step is a choice.
      const first = page.getByRole("radio", { name: choices[7], exact: true });
      await tabTo((await first.count()) ? first : choice);
      await page.keyboard.press((await first.count()) ? "ArrowDown" : "Enter");
    }
    expect((await saved).ok()).toBe(true);
    await expect(bell(names[0])).toBeVisible();
    await expect(page.getByText(none[3])).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(heading).toHaveCount(0);
    await expect(bell(names[0])).toBeFocused();
    await page.reload();
    await expect(bell(names[0])).toBeVisible();
    await press(bell(names[0]));
    await expect(page.getByText(none[3])).toBeVisible();
    if (await list.count()) await expect(list.locator("option:checked")).toHaveText(choices[3]);
    else if ((await choice.getAttribute("aria-pressed")) !== null) await expect(choice).toHaveAttribute("aria-pressed", "true");
    else await expect(choice).toBeChecked();

    // To the page, and the links.
    await press(panel.getByRole("link", { name: own.title, exact: true }));
    await expect(page).toHaveURL(/\/applications$/);
    await expect(heading).toHaveCount(0);
    await expect(page.getByText(googleHint)).toBeVisible();
    await noOverflow(page);
    const link = (name: string) => page.getByRole("listitem").getByRole("link", { name: `${google}: ${name}`, exact: true });
    const parameters = async (name: string) => {
      const { searchParams } = new URL((await link(name).getAttribute("href"))!);
      return [searchParams.get("text"), searchParams.get("dates"), searchParams.get("details")];
    };
    const compact = (date: string) => date.replaceAll("-", "");
    expect(await parameters(EXAM)).toEqual([EXAM, `${compact(dayIn(5))}/${compact(dayIn(6))}`, "Synthetic Robotics, Example Academy"]);
    const [, moment] = await parameters(VISIT);
    expect(moment).toMatch(new RegExp(`^(${compact(dayIn(20))}T0[67]3000Z)/\\1$`)); // 9:30 in Romania, in winter or summer time
    await expect(page.getByRole("link", { name: `${google}: ${EXAM}`, exact: true })).toHaveCount(2); // in the countdown too

    // Only following a link opens Google, in a new tab that knows nothing about this one.
    expect(toGoogle).toEqual([]);
    const address = (await link(EXAM).getAttribute("href"))!;
    const opening = page.context().waitForEvent("page");
    await press(link(EXAM));
    const opened = await opening;
    await expect(opened).toHaveTitle("Synthetic answer");
    expect(toGoogle).toEqual([{ address, referrer: undefined }]);
    expect(await opened.evaluate(() => window.opener)).toBeNull();
    await expect(page).toHaveURL(/\/applications$/);
    expect(problems).toEqual([]);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the path in the countdown, with motion: ${reducedMotion}`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ reducedMotion });
    await signIn(page);
    await page.goto("/applications");
    const path = page.getByTestId("deadline-path");
    await path.scrollIntoViewIfNeeded();
    const first = await path.screenshot();
    const running = () => path.evaluate((element) =>
      element.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running").length + element.querySelectorAll("animate, animateMotion, animateTransform").length);
    await expect(path).toHaveAttribute("data-progress", "0.375"); // the exam in 5 days
    if (reducedMotion === "reduce") expect(await running()).toBe(0);
    await page.waitForTimeout(5_000);
    expect(await running()).toBe(0);
    const last = await path.screenshot();
    // In its place at once, or on its way there.
    expect(first.equals(last)).toBe(reducedMotion === "reduce");
    await page.waitForTimeout(700);
    expect((await path.screenshot()).equals(last), "everything stands still").toBe(true);

    // Beside the text, or below it on a phone.
    const [picture, title] = await Promise.all([path.boundingBox(), page.getByText(EXAM, { exact: true }).first().boundingBox()]);
    if (isMobile) expect(picture!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
    else expect(picture!.x).toBeGreaterThan(title!.x);
    await noOverflow(page);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the stopwatch in the countdown, with motion: ${reducedMotion}`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ reducedMotion });
    // The ring moves a little with every new minute, which is not an animation that goes on. Timers and animations still run.
    await page.clock.setFixedTime(new Date());
    await signIn(page);
    // The server says when each date was added, which is now. As if that had been 5 days ago:
    await page.route("**/api/applications", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      for (const date of body.dates) {
        expect(Math.abs(Date.now() - Date.parse(date.created_at))).toBeLessThan(60_000);
        date.created_at = new Date(Date.now() - 5 * 86_400_000).toISOString();
      }
      await route.fulfill({ response, json: body });
    });
    await page.goto("/applications");
    const watch = page.getByTestId("stopwatch");
    await watch.scrollIntoViewIfNeeded();
    const first = await watch.screenshot();
    const running = () => watch.evaluate((element) =>
      element.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running").length + element.querySelectorAll("animate, animateMotion, animateTransform").length);
    if (reducedMotion === "reduce") expect(await running()).toBe(0);
    await expect(watch).toHaveAttribute("data-ring", /^0\.(4[5-9]\d|500)$/); // 5 days of 10 to 11, until the end of the exam's day
    await expect(watch.locator("[data-part=days]")).toBeVisible();
    await page.waitForTimeout(5_000);
    expect(await running()).toBe(0);
    const last = await watch.screenshot();
    // In its place at once, or on its way there.
    expect(first.equals(last)).toBe(reducedMotion === "reduce");
    await page.waitForTimeout(700);
    expect((await watch.screenshot()).equals(last), "everything stands still").toBe(true);

    // The parts are on the dial.
    const [picture, part] = await Promise.all([watch.boundingBox(), watch.locator("[data-part=days]").boundingBox()]);
    expect(part!.x).toBeGreaterThan(picture!.x);
    expect(part!.x + part!.width).toBeLessThan(picture!.x + picture!.width);
    await noOverflow(page);
  });
}
