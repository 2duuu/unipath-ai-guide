/**
 * The bell in the header and the calendar file against the real API, in both languages
 * (docs/decisions/0022-reminders-and-calendar-file.md). On desktop the bell is used with the keyboard alone; on mobile
 * the screen is 360 px wide and the menu stays closed. All names and dates are invented.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { one, parts, readCalendar, textIn } from "../src/test/calendar.ts";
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

/** A new account with the package, an exam in 5 days and a visit in 20, signed in on every page of this test. */
async function signIn(page: Page) {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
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
}

for (const language of ["en", "ro"] as const) {
  test(`the bell shows a date and the calendar file downloads, in ${language}`, async ({ page, isMobile }) => {
    const own = all[language];
    const { names, choices, none, remindMe, title, download } = own.reminders;
    const bell = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await signIn(page);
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
    // The smallest element with the heading, the sentence and the link. The header has the same link outside the panel.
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

    // To the page, and the file.
    await press(panel.getByRole("link", { name: own.title, exact: true }));
    await expect(page).toHaveURL(/\/applications$/);
    await expect(heading).toHaveCount(0);
    await expect(page.getByText(own.reminders.downloadHint)).toBeVisible();
    await noOverflow(page);
    const downloading = page.waitForEvent("download");
    await press(page.getByRole("button", { name: download, exact: true }));
    const file = await downloading;
    expect(file.suggestedFilename()).toBe("unihub-dates.ics");
    const events = parts(readCalendar(await readFile(await file.path())), "VEVENT");
    expect(events.map((event) => textIn(event, "SUMMARY")).sort()).toEqual([EXAM, VISIT]);
    const [exam] = events.filter((event) => textIn(event, "SUMMARY") === EXAM);
    expect(one(exam, "DTSTART").value).toBe(dayIn(5).replaceAll("-", ""));
    expect(textIn(exam, "DESCRIPTION")).toContain(own.addedByYou);
    expect(parts(exam, "VALARM")).toHaveLength(2);
    expect(problems).toEqual([]);
  });
}
