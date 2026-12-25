/**
 * The training's page and the CV against the real API, in both languages (docs/decisions/0028-cv-and-letter-training.md). On desktop the
 * journey uses only the keyboard; on mobile the screen is 320 px wide. Also other widths, two tabs, and the picture with and without motion.
 * All texts are invented.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import documents from "../src/test/documentsText.json" with { type: "json" };
import all from "../src/test/trainingText.json" with { type: "json" };
import { pdfText, readPdf, squash } from "../src/test/readFiles";

type Language = keyof typeof all;
const CARDS = "/cv-and-letter-training";
const CV = "/cv-and-letter-training/cv";
const NAME = "Ștefania Synthetic";
const SCHOOL = "Synthetic mathematics";
const PLACE = "Example school";
const SKILL = "Synthetic soldering";
const ENTRY = { title: SCHOOL, place: PLACE, start: "2023", end: "now", details: "" };

const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const say = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));

/** Moves focus with Tab only. */
async function tabTo(target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 200; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await target.page().keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${target}`);
}

/** A new account with the package, signed in on every page of this test, in this language. */
async function signIn(page: Page, language: Language) {
  const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const send = async (method: "POST" | "PUT", path: string, data: object, token?: string) => {
    const response = await page.request.fetch(path, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
    return response.json();
  };
  const { access_token: token } = await send("POST", "/api/auth/register", { username, email: `${username}@example.com`, password: "synthetic-pass-1" });
  await send("POST", "/api/user/claim-package", { package_tier: "application_prep" }, token);
  await page.context().addInitScript(([value, code]) => {
    localStorage.setItem("access_token", value);
    localStorage.setItem("unihub.language", code);
  }, [token, language]);
  return {
    add: (path: string, data: object) => send("POST", path, data, token),
    save: (part: string, content: object) => send("PUT", `/api/training/cv/${part}`, { content, revision: null }, token),
    cv: async () => (await (await page.request.get("/api/training", { headers: { Authorization: `Bearer ${token}` } })).json()).cv,
  };
}
const stepsOf = (page: Page, language: Language) => page.getByRole("navigation", { name: all[language].steps, exact: true });
const step = (page: Page, language: Language, name: string) => stepsOf(page, language).getByRole("button", { name, exact: true });

for (const language of ["en", "ro"] as const) {
  test(`a student writes a CV, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const { parts, fields } = own;
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const title = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
    const written = (name: string) => step(page, language, say(own.written, { step: name }));
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const typeInto = async (label: string, text: string) => {
      const target = main.getByLabel(label, { exact: true });
      if (isMobile) return target.fill(text);
      await tabTo(target);
      await page.keyboard.type(text);
    };

    const problems: string[] = [];
    const isPrivate = /Synthetic|Example school/;
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (isPrivate.test(message.text())) problems.push(message.text());
    });
    page.on("request", (request) => {
      const { origin, protocol } = new URL(request.url());
      if (isPrivate.test(decodeURIComponent(request.url()))) problems.push(request.url());
      if (request.method() !== "GET" && protocol !== "blob:" && origin !== new URL(page.url()).origin) problems.push(`sent to ${origin}`);
    });
    page.on("dialog", (dialog) => dialog.accept());
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { add } = await signIn(page, language);
    const { id } = await add("/api/applications", { program_name: "Robotics", university_name: "Academy" });
    await add("/api/application-documents", { application_id: id, documents: [{ kind: "cv" }] });

    // From the checklist to the CV.
    await page.goto("/documents");
    await press(page.getByRole("link", { name: own.fromDocuments, exact: true }));
    await expect(page).toHaveURL(new RegExp(`${CV}$`));
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(title(parts.contact)).toBeVisible();
    await noOverflow(page);
    await typeInto(fields.contact.name, NAME);
    await press(button(own.next));
    await expect(title(parts.education)).toBeFocused();
    await typeInto(fields.education.title, SCHOOL);
    await typeInto(fields.education.place, PLACE);
    await expect(main.getByText(own.savedNow, { exact: true })).toBeVisible();
    await expect(written(parts.education)).toBeVisible();
    await noOverflow(page);
    if (!isMobile) await title(parts.education).focus(); // back up, as Shift and Tab would
    await press(button(own.add));
    await expect(button(SCHOOL)).toHaveAttribute("aria-expanded", "false");
    for (const next of [parts.projects, parts.activities, parts.languages, parts.skills]) {
      await press(button(own.next));
      await expect(title(next)).toBeFocused();
      await noOverflow(page);
    }
    await typeInto(fields.skills.name, SKILL);
    await expect(main.getByText(own.savedNow, { exact: true })).toBeVisible();

    // A reload opens the first section that is not written, and keeps the rest.
    await page.reload();
    await expect(title(parts.projects)).toBeVisible();
    await expect(written(parts.education)).toBeVisible();
    await press(written(parts.education));
    await expect(main.getByLabel(fields.education.title, { exact: true })).toHaveValue(SCHOOL);

    // The preview and the file.
    if (!isMobile) await page.reload();
    await press(step(page, language, parts.preview));
    await expect(title(parts.preview)).toBeFocused();
    for (const text of [NAME, SCHOOL, PLACE, SKILL]) await expect(main.getByText(text).first()).toBeVisible();
    await expect(main.getByText(own.notWritten)).toBeVisible();
    await noOverflow(page);
    const downloading = page.waitForEvent("download");
    await press(button(own.download));
    const file = await downloading;
    expect(file.suggestedFilename()).toBe("CV.pdf");
    const text = pdfText(await readPdf(await readFile(await file.path())));
    for (const part of [NAME, all.en.parts.education, SCHOOL, PLACE, all.en.parts.skills, SKILL]) expect(text).toContain(squash(part));
    expect(text).not.toContain(all.en.parts.projects);
    expect(text).not.toMatch(/unihub/i);

    // The cards count two sections, and nothing changed in the checklist.
    if (!isMobile) await title(parts.preview).focus();
    await press(main.getByRole("link", { name: own.title }).first());
    await expect(page).toHaveURL(new RegExp(`${CARDS}$`));
    await expect(main.getByText(say(own.progress, { n: 2, total: 5 }))).toBeVisible();
    await noOverflow(page);
    await press(main.getByRole("link", { name: own.cards[0], exact: true }));
    await press(step(page, language, parts.preview));
    await press(button(own.delete));
    await expect(main.getByText(own.deleted, { exact: true })).toBeVisible();
    await expect(main.getByText(own.empty)).toBeVisible();
    await page.reload();
    await expect(title(parts.contact)).toBeVisible();
    await expect(main.getByLabel(fields.contact.name, { exact: true })).toHaveValue("");
    await page.goto("/documents");
    const status = page.getByRole("combobox", { name: `${documents[language].status}: ${documents[language].kinds.cv}`, exact: true });
    await expect(status.locator("option:checked")).toHaveText(documents[language].statuses.todo);

    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, document.title]))).not.toMatch(isPrivate);
    expect(problems).toEqual([]);
  });
}

for (const [width, height] of [[320, 640], [844, 390], [768, 1024]]) {
  test(`long texts fit on a screen of ${width} x ${height}, and everything can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const own = all.ro; // the longer texts
    const { save } = await signIn(page, "ro");
    const long = "S".repeat(200);
    await save("contact", { name: long, email: `${"s".repeat(180)}@example.com`, phone: "+40 700 000 000" });
    await save("education", [{ ...ENTRY, title: long }, { ...ENTRY, title: `${long.slice(1)}T`, details: long }]);
    await page.goto("/cv-and-letter-training");
    await expect(page.getByText(say(own.progress, { n: 1, total: 5 }))).toBeVisible();
    await noOverflow(page);
    await page.goto("/cv-and-letter-training/cv");
    await expect(stepsOf(page, "ro")).toBeVisible();
    for (const [name, label] of Object.entries(own.parts)) {
      const isWritten = name === "education";
      await step(page, "ro", isWritten ? say(own.written, { step: label }) : label).click();
      await expect(page.getByRole("heading", { level: 2, name: label, exact: true })).toBeFocused();
      await noOverflow(page);
      const controls = page.getByRole("main").locator("button, a, input, select, textarea").filter({ visible: true });
      for (const control of await controls.all()) {
        await control.scrollIntoViewIfNeeded();
        const box = (await control.boundingBox())!;
        expect.soft(box.x, `${name}: ${await control.textContent()}`).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, `${name}: ${await control.textContent()}`).toBeLessThanOrEqual(width);
      }
    }
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the picture of the CV, with motion: ${reducedMotion}`, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion });
    const { save } = await signIn(page, "en");
    await save("education", [ENTRY]);
    await save("skills", [{ name: SKILL, details: "" }]);
    // Notes from the first moment on whether anything in the pictures moves for longer than a frame.
    await page.addInitScript(() => {
      const state = window as unknown as { hasMoved: boolean };
      state.hasMoved = false;
      const look = () => {
        for (const each of Array.from(document.querySelectorAll("[data-testid=training-sheet]"))) {
          state.hasMoved ||= each.querySelector("animate, animateMotion, animateTransform") !== null
            || each.getAnimations({ subtree: true }).some((animation) =>
              animation.playState === "running" && Number(animation.effect!.getComputedTiming().endTime) > 20);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await page.goto("/cv-and-letter-training");
    const sheet = page.locator("[data-testid=training-sheet][data-total]");
    await expect(sheet).toHaveAttribute("data-written", "2");
    await expect(sheet).toHaveAttribute("data-total", "5");
    await expect(page.getByTestId("training-sheet")).toHaveCount(3);
    await sheet.scrollIntoViewIfNeeded();
    await page.waitForTimeout(reducedMotion === "reduce" ? 300 : 3_000);
    expect(await page.evaluate(() => (window as unknown as { hasMoved: boolean }).hasMoved)).toBe(reducedMotion === "no-preference");
    const first = await sheet.screenshot();
    await page.waitForTimeout(500);
    expect((await sheet.screenshot()).equals(first), "everything stands still").toBe(true);
  });
}

test("two tabs never overwrite each other silently", async ({ page, context }) => {
  const own = all.en;
  const { save, cv } = await signIn(page, "en");
  await save("skills", [{ name: "Synthetic start", details: "" }]);
  const second = await context.newPage();
  const open = async (tab: Page) => {
    await tab.goto("/cv-and-letter-training/cv");
    await step(tab, "en", "Skills, written").click();
    const field = tab.getByRole("main").getByLabel(own.fields.skills.name, { exact: true });
    await expect(field).toHaveValue("Synthetic start");
    return field;
  };
  const [here, there] = [await open(page), await open(second)];
  await there.fill("Synthetic other");
  await expect(second.getByText(own.savedNow, { exact: true })).toBeVisible();
  await here.fill("Synthetic mine");
  const alert = page.getByRole("main").getByRole("alert").filter({ hasText: own.conflict });
  await expect(alert).toBeVisible();
  await expect(page.getByRole("main").getByText("Synthetic other")).toBeVisible();
  expect((await cv()).skills.content).toEqual([{ name: "Synthetic other", details: "" }]);
  await page.getByRole("button", { name: own.keepMine, exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect.poll(async () => (await cv()).skills.content).toEqual([{ name: "Synthetic mine", details: "" }]);
  await expect(here).toHaveValue("Synthetic mine");

  // The second tab now has the older version, and takes the newer one.
  await there.fill("Synthetic late");
  await expect(second.getByRole("main").getByRole("alert").filter({ hasText: own.conflict })).toBeVisible();
  await second.getByRole("button", { name: own.useOther, exact: true }).click();
  await expect(there).toHaveValue("Synthetic mine");
  expect((await cv()).skills.content).toEqual([{ name: "Synthetic mine", details: "" }]);
});
