/**
 * The document checklist against the real API, in both languages (docs/decisions/0024-document-checklist.md). On desktop the journey uses
 * only the keyboard; on mobile the screen is 320 px wide. Also a phone held sideways and the folder with and without motion.
 * All names and dates are invented.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import dates from "../src/test/applicationsText.json" with { type: "json" };
import all from "../src/test/documentsText.json" with { type: "json" };

const ZONE = "Europe/Bucharest";
test.use({ timezoneId: ZONE });

const PROGRAM = "Synthetic Robotics";
const UNIVERSITY = "Example Academy";
const ESSAY = "Synthetic essay";
/** The bell is part of the profile button (docs/decisions/0025-navbar-order-and-profile-panel.md). */
const PROFILE = { en: "My profile", ro: "Profilul meu" };
type Language = keyof typeof all;

/** The student's calendar day in this many days, as "YYYY-MM-DD". */
const dayIn = (days: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now() + days * 86_400_000);
const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const progress = (language: Language, n: number, total: number) =>
  all[language].progress.replace("{n}", String(n)).replace("{total}", String(total));

/** Moves focus with Tab only. */
async function tabTo(target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 200; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

/** A new account with the package and an application, signed in on every page of this test, in this language. */
async function signIn(page: Page, language: Language) {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const send = async (path: string, data: object, token?: string) => {
    const response = await page.request.post(path, { data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
    return response.json();
  };
  const { access_token: token } = await send("/api/auth/register", { username, email: `${username}@example.com`, password: "synthetic-pass-1" });
  await send("/api/user/claim-package", { package_tier: "application_prep" }, token);
  const add = (path: string, data: object) => send(path, data, token);
  const { id } = await add("/api/applications", { program_name: PROGRAM, university_name: UNIVERSITY });
  await page.addInitScript(([value, code]) => {
    localStorage.setItem("access_token", value);
    localStorage.setItem("unihub.language", code);
  }, [token, language]);
  return { id: id as number, add, username };
}

for (const language of ["en", "ro"] as const) {
  test(`a student keeps a checklist of documents, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const { names, title: reminders } = dates[language].reminders;
    const [diploma, cv] = [own.kinds.diploma, own.kinds.cv];
    const heading = page.getByRole("heading", { level: 1, name: own.title, exact: true });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    let username = "";
    const bell = (count: number) => {
      const name = (names as Record<string, string>)[count] ?? names[3].replace("3", String(count));
      return page.getByRole("button", { name: `${PROFILE[language]}: ${username}. ${name}`, exact: true }).filter({ visible: true });
    };
    const press = async (target: Locator, key = "Enter") => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press(key);
    };
    const typeInto = async (target: Locator, text: string) => {
      if (isMobile) return target.fill(text);
      await tabTo(target);
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type(text);
    };
    const setDate = async (target: Locator, date: string) => {
      if (isMobile) return target.fill(date);
      const [year, month, day] = date.split("-");
      await tabTo(target);
      await page.keyboard.type(`${month}${day}${year}`); // the browser's own language is American English
      await expect(target).toHaveValue(date);
    };
    const send = () => press(page.locator("main form button[type=submit]"));
    const select = (name: string) => page.getByRole("combobox", { name: `${own.status}: ${name}`, exact: true });
    /** From "to do" to "ready", with one quick choice more on the way with the keyboard. */
    const makeReady = async (name: string) => {
      const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.request().postData()!.includes('"ready"'));
      if (isMobile) await select(name).selectOption({ label: own.statuses.ready });
      else {
        await tabTo(select(name));
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("ArrowDown");
      }
      expect((await saved).ok()).toBe(true);
      await expect(select(name).locator("option:checked")).toHaveText(own.statuses.ready);
    };

    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (/Synthetic|Example/.test(message.text())) problems.push(message.text());
    });
    page.on("request", (request) => {
      if (/Synthetic|Example/.test(decodeURIComponent(request.url()))) problems.push(request.url());
    });
    page.on("filechooser", () => problems.push("a file dialog"));
    page.on("dialog", (dialog) => dialog.accept());
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    ({ username } = await signIn(page, language));

    // The empty checklist, and three documents that are due in 5 days.
    await page.goto("/documents");
    await expect(heading).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.getByText(own.empty)).toBeVisible();
    await expect(page.getByText(own.noDocuments).first()).toBeVisible();
    await expect(bell(0)).toBeVisible();
    await noOverflow(page);
    await press(button(own.add));
    await expect(page.getByText(own.general)).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(6);
    await noOverflow(page);
    await send();
    await expect(page.getByText(own.chooseError)).toBeVisible();
    await expect(page.getByLabel(own.another, { exact: true })).toBeFocused();
    if (!isMobile) await page.getByRole("checkbox").first().focus(); // back up, as Shift and Tab would
    await press(page.getByRole("checkbox", { name: diploma, exact: true }), "Space");
    await press(page.getByRole("checkbox", { name: cv, exact: true }), "Space");
    await typeInto(page.getByLabel(own.another, { exact: true }), ESSAY);
    await setDate(page.getByLabel(own.dueForAll, { exact: true }), dayIn(5));
    await send();
    await expect(button(own.add)).toBeFocused();
    const shown = page.getByRole("heading", { level: 3 });
    await expect(shown).toHaveText([diploma, cv, ESSAY]);
    await expect(page.getByText(progress(language, 0, 3)).first()).toBeVisible();
    await expect(bell(3)).toBeVisible();
    await noOverflow(page);

    // Among the dates and in the bell, and back.
    const left = language === "en" ? "In 5 days" : "Peste 5 zile";
    const asDate = (name: string) => own.asDate.replace("{name}", name);
    await press(page.getByRole("main").getByRole("link", { name: dates[language].title, exact: true }).first());
    await expect(page).toHaveURL(/\/applications$/);
    const countdown = page.locator("section").filter({ has: page.getByTestId("stopwatch") }).last();
    await expect(countdown).toContainText(asDate("")); // which of the three is first is left open
    await expect(countdown).toContainText(left);
    await expect(page.getByRole("listitem").filter({ hasText: asDate(ESSAY) })).toContainText(left);
    await expect(page.getByText(own.noGoogle)).toBeVisible();
    await expect(page.locator("a[href*='calendar.google']")).toHaveCount(0);
    await noOverflow(page);
    await press(bell(3));
    await expect(page.getByRole("heading", { name: reminders, exact: true })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: asDate(cv) }).filter({ visible: true }).first()).toBeVisible();
    await noOverflow(page);
    // The panel appears some milliseconds before it listens for Escape: wait until the page has nothing left to do.
    await page.evaluate(() => new Promise<void>((done) => requestIdleCallback(() => done())));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: reminders, exact: true })).toHaveCount(0);
    await expect(bell(3)).toBeFocused();
    await press(page.getByRole("link", { name: `${own.open}: ${PROGRAM}, ${UNIVERSITY}`, exact: true }).last());
    await expect(page).toHaveURL(/\/documents$/);
    await expect(heading).toBeFocused();
    await expect(shown).toHaveText([diploma, cv, ESSAY]);

    // Ready: it leaves the bell and the countdown, and stays ready.
    await makeReady(diploma);
    await expect(page.getByText(progress(language, 1, 3)).first()).toBeVisible();
    await expect(bell(2)).toBeVisible();
    await page.reload();
    await expect(shown).toHaveText([diploma, cv, ESSAY]);
    await expect(select(diploma).locator("option:checked")).toHaveText(own.statuses.ready);
    await expect(bell(2)).toBeVisible();

    // Another name, a later date and a note.
    await press(button(`${own.edit}: ${ESSAY}`));
    await typeInto(page.getByLabel(own.name, { exact: true }), `${ESSAY} 2`);
    await setDate(page.getByLabel(own.due, { exact: true }), dayIn(20));
    await typeInto(page.getByLabel(own.note, { exact: true }), "Synthetic note");
    await noOverflow(page);
    await send();
    await expect(button(`${own.edit}: ${ESSAY} 2`)).toBeFocused();
    await expect(shown).toHaveText([diploma, cv, `${ESSAY} 2`]);
    await expect(page.getByText("Synthetic note")).toBeVisible();
    await expect(bell(1)).toBeVisible();

    if (!isMobile) await heading.focus();
    await press(button(`${own.delete}: ${ESSAY} 2`));
    await expect(shown).toHaveText([diploma, cv]);
    await expect(heading).toBeFocused();
    await makeReady(cv);
    await expect(page.getByText(progress(language, 2, 2)).first()).toBeVisible();
    await expect(bell(0)).toBeVisible();
    await noOverflow(page);

    await page.goto("/applications");
    await expect(page.getByText(own.line.replace("{n}", "2").replace("{total}", "2"))).toBeVisible();
    await expect(page.getByRole("heading", { name: dates[language].groups.done })).toBeVisible();
    await expect(page.getByTestId("stopwatch")).toHaveCount(0);
    await noOverflow(page);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]))).not.toMatch(/Synthetic (essay|note)/);
    expect(problems).toEqual([]);
  });
}

for (const size of [{ width: 320, height: 640 }, { width: 740, height: 360 }]) {
  test(`long names fit on a screen of ${size.width} x ${size.height}, and everything can be reached`, async ({ page }) => {
    await page.setViewportSize(size);
    const own = all.ro; // the longer texts
    const { id, add } = await signIn(page, "ro");
    const long = "S".repeat(200);
    await add("/api/application-documents", {
      application_id: id, due_date: dayIn(3),
      documents: [{ name: long }, { kind: "recommendation_letter" }, { kind: "language_certificate" }],
    });
    await page.goto("/documents");
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(3);
    await noOverflow(page);
    const expectReachable = async (...parts: Locator[]) => {
      for (const part of parts) {
        await part.scrollIntoViewIfNeeded();
        await expect(part).toBeInViewport({ ratio: 0.95 });
      }
    };
    const letter = own.kinds.recommendation_letter;
    await expectReachable(
      page.getByRole("combobox", { name: `${own.status}: ${letter}` }), page.getByRole("button", { name: `${own.edit}: ${letter}` }),
      page.getByRole("button", { name: `${own.delete}: ${letter}` }), page.getByRole("button", { name: own.add }),
    );
    await page.getByRole("button", { name: own.add }).click();
    await noOverflow(page);
    const form = page.locator("main form");
    await expectReachable(page.getByLabel(own.another), page.getByLabel(own.dueForAll), form.locator("button[type=submit]"), form.getByRole("button", { name: own.cancel }));
    await form.getByRole("button", { name: own.cancel }).click();
    await page.getByRole("button", { name: `${own.edit}: ${long}` }).click();
    await noOverflow(page);
    await expectReachable(page.getByLabel(own.name, { exact: true }), page.getByLabel(own.note), form.locator("button[type=submit]"));

    await page.goto("/applications");
    await expect(page.getByRole("heading", { name: own.asDate.replace("{name}", long) })).toBeVisible();
    await noOverflow(page);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the folder, with motion: ${reducedMotion}`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion });
    const { id, add } = await signIn(page, "en");
    const { id: second } = await add("/api/applications", { program_name: "Synthetic History", university_name: "Example College" });
    await add("/api/application-documents", { application_id: id, documents: [{ kind: "cv" }] });
    await add("/api/application-documents", { application_id: second, documents: [{ kind: "diploma" }, { kind: "cv" }, { name: ESSAY }] });
    await page.goto("/documents");
    const folder = page.getByTestId("document-folder");
    await expect(folder).toHaveAttribute("data-total", "1");
    await page.waitForTimeout(3_000);

    /** Whether anything in the folder moves for longer than a frame, in the first half second after an action. */
    const movesAfter = (action: "open" | "ready") => page.evaluate(([what, status]) => new Promise<boolean>((resolve) => {
      if (what === "open") Array.from(document.querySelectorAll<HTMLElement>("main h2 button")).find((each) => each.textContent!.includes("Synthetic History"))!.click();
      else {
        const list = document.querySelector<HTMLSelectElement>("main select")!;
        list.value = Array.from(list.options).find((option) => option.text.trim() === status)!.value;
        list.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const start = performance.now();
      let moved = false;
      const look = () => {
        for (const each of Array.from(document.querySelectorAll("[data-testid=document-folder]"))) {
          moved ||= each.getAnimations({ subtree: true }).some((animation) =>
            animation.playState === "running" && Number(animation.effect!.getComputedTiming().endTime) > 20);
          moved ||= each.querySelector("animate, animateMotion, animateTransform") !== null;
        }
        if (performance.now() - start < 500) requestAnimationFrame(look);
        else resolve(moved);
      };
      look();
    }), [action, all.en.statuses.ready]);
    const expectStill = async () => {
      await folder.scrollIntoViewIfNeeded();
      const first = await folder.screenshot();
      await page.waitForTimeout(500);
      expect((await folder.screenshot()).equals(first), "everything stands still").toBe(true);
    };

    for (const [action, ready] of [["open", "0"], ["ready", "1"]] as const) {
      expect(await movesAfter(action), action).toBe(reducedMotion === "no-preference");
      await expect(folder).toHaveCount(1);
      await expect(folder).toHaveAttribute("data-ready", ready);
      await expect(folder).toHaveAttribute("data-total", "3");
      if (reducedMotion === "no-preference") await page.waitForTimeout(2_500);
      await expectStill();
    }
    await noOverflow(page);
  });
}
