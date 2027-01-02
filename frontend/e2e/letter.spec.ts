/**
 * The motivation letter against the real API, without AI, in both languages (docs/decisions/0033-motivation-letter.md and 0041). On desktop the journey uses only
 * the keyboard; on mobile the screen is 320 px wide. Also every step at other widths, and the picture with and without motion. All texts are invented.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import documents from "../src/test/documentsText.json" with { type: "json" };
import letters from "../src/test/lettersText.json" with { type: "json" };
import all from "../src/test/trainingText.json" with { type: "json" };
import { pdfText, readPdf, squash } from "../src/test/readFiles";

type Language = keyof typeof letters;
const LETTERS = "/cv-and-letter-training/motivation-letter";
const PROGRAM = { program_name: "Robotics", university_name: "Academy" };
const NAME = `${PROGRAM.program_name}, ${PROGRAM.university_name}`;
const ANSWER = "Synthetic radio of my neighbour";
const TEXT = "Synthetic beginning: I repaired a radio.";
const GREETING = "Synthetic reader,";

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

/** A new account with the package and an application, signed in on every page of this test, in this language. */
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
  const { id } = await send("POST", "/api/applications", PROGRAM, token);
  return {
    add: (path: string, data: object) => send("POST", path, { application_id: id, ...data }, token),
    save: (part: string, content: object) => send("PUT", `/api/training/letters/${id}/${part}`, { content, revision: null }, token),
    letter: async () => (await (await page.request.get("/api/training", { headers: { Authorization: `Bearer ${token}` } })).json()).letters[id],
  };
}
const section = (text: string) => ({ answers: [], text, draft: null });
const stepOf = (page: Page, language: Language, step: keyof typeof letters.en.parts) => {
  const name = letters[language].parts[step];
  const written = say(all[language].written, { step: name });
  const steps = page.getByRole("navigation", { name: letters[language].steps, exact: true });
  return steps.getByRole("button", { name, exact: true }).or(steps.getByRole("button", { name: written, exact: true }));
};

for (const language of ["en", "ro"] as const) {
  test(`a student writes a motivation letter, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = letters[language], cv = all[language];
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const title = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
    const input = (name: string) => main.getByRole("textbox", { name, exact: true });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const typeInto = async (target: Locator, text: string) => {
      if (isMobile) return target.fill(text);
      await tabTo(target);
      await page.keyboard.type(text);
    };
    /** Back to the top of the page, as Shift and Tab would. */
    const goBack = async (heading: Locator) => { if (!isMobile) await heading.focus(); };
    const download = async (name: string) => {
      const downloading = page.waitForEvent("download");
      await press(button(name));
      const file = await downloading;
      return { name: file.suggestedFilename(), text: pdfText(await readPdf(await readFile(await file.path()))) };
    };

    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.text().includes("Synthetic")) problems.push(message.text());
    });
    page.on("request", (request) => {
      if (decodeURIComponent(request.url()).includes("Synthetic")) problems.push(request.url());
    });
    page.on("dialog", (dialog) => dialog.accept());
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { add, letter } = await signIn(page, language);
    await add("/api/application-documents", { documents: [{ kind: "motivation_letter" }] });

    // From the checklist to the letter of this application, and one answer without AI.
    await page.goto("/documents");
    await press(page.getByRole("link", { name: own.fromDocuments, exact: true }));
    await expect(page).toHaveURL(new RegExp(`${LETTERS}$`));
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(main.getByText(say(own.for, { program: PROGRAM.program_name, university: PROGRAM.university_name }))).toBeVisible();
    await expect(title(own.parts.opening)).toBeVisible();
    await noOverflow(page);
    await typeInto(input(own.questions.opening.moment), ANSWER);
    await press(button(cv.rephrase.continue));
    await expect(input(own.questions.opening.interest)).toBeVisible();
    await expect(main.getByText(ANSWER, { exact: true })).toBeVisible();
    await typeInto(input(own.text), TEXT);
    await expect(main.getByText(cv.savedNow, { exact: true })).toBeVisible();
    await expect(main.getByText(say(own.progress, { n: 1 }))).toBeVisible();
    await noOverflow(page);
    await expect.poll(async () => (await letter())?.opening?.content.text).toBe(TEXT);

    // Everything is there after the site is loaded again. By way of another page, because a reload alone may keep the letter open.
    await page.goto("/documents");
    await page.goto(LETTERS);
    await press(main.getByRole("link", { name: NAME, exact: true }));
    await expect(title(own.parts.field)).toBeVisible();

    // The whole letter in one place, to be written without AI.
    await press(stepOf(page, language, "letter"));
    await expect(title(own.parts.letter)).toBeFocused();
    await expect(main.getByText(own.whole.off, { exact: true })).toBeVisible();
    await expect(input(own.parts.opening)).toHaveValue(TEXT);
    await expect(input(own.parts.field)).toHaveValue("");
    await expect(button(own.whole.write)).toHaveCount(0);
    await noOverflow(page);
    await goBack(page.getByRole("heading", { level: 1 }));
    await press(stepOf(page, language, "details"));
    await expect(title(own.parts.details)).toBeFocused();
    await typeInto(input(own.fields.greeting), GREETING);
    await press(button(own.fill));
    await expect(input(own.fields.program)).toHaveValue(PROGRAM.program_name);
    await expect(main.getByText(cv.savedNow, { exact: true })).toBeVisible();
    await noOverflow(page);

    // The preview and the files.
    await goBack(page.getByRole("heading", { level: 1 }));
    await press(stepOf(page, language, "preview"));
    await expect(title(own.parts.preview)).toBeFocused();
    await expect(main.getByText(TEXT).first()).toBeVisible();
    await expect(main.getByText(say(own.missing, { section: own.parts.field }))).toBeVisible();
    await noOverflow(page);
    const file = await download(cv.download);
    expect(file.name).toBe(letters.en.file);
    for (const part of [`${letters.en.applicationFor}: ${NAME}`, GREETING, TEXT]) expect(file.text).toContain(squash(part));
    expect(file.text).not.toMatch(/unihub/i);
    await goBack(title(own.parts.preview));
    const toggle = main.getByRole("button", { name: own.history }).or(main.locator("summary", { hasText: own.history }));
    await press(toggle);
    await expect(main.getByText(own.historyNote)).toBeVisible();
    await expect(main.getByText(own.version).first()).toBeVisible();
    await noOverflow(page);
    const steps = await download(own.downloadHistory);
    expect(steps.name).toBe(own.historyFile);
    for (const part of [own.version, ANSWER, TEXT]) expect(steps.text).toContain(squash(part));

    // Deleting it leaves the application and its checklist as they were.
    await goBack(title(own.parts.preview));
    await press(button(own.delete));
    await expect(main.getByText(cv.deleted, { exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: NAME, exact: true })).toBeVisible();
    await expect(main.getByText(own.notStarted)).toBeVisible();
    expect(await letter()).toBeUndefined();
    await page.goto("/documents");
    const status = page.getByRole("combobox", { name: `${documents[language].status}: ${documents[language].kinds.motivation_letter}`, exact: true });
    await expect(status.locator("option:checked")).toHaveText(documents[language].statuses.todo);

    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, document.title]))).not.toContain("Synthetic");
    expect(problems).toEqual([]);
  });
}

for (const width of [320, 768, 1024]) {
  test(`every step fits a screen ${width} px wide, with long texts`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { save } = await signIn(page, "ro");
    const long = "Synthetic".repeat(30);
    await save("opening", { ...section(`${long} ${TEXT}`), answers: [{ about: "moment", question: letters.ro.questions.opening.moment, answer: long }] });
    await page.goto(LETTERS);
    await noOverflow(page);
    await page.getByRole("main").getByRole("link", { name: NAME, exact: true }).click();
    for (const step of Object.keys(letters.ro.parts) as (keyof typeof letters.ro.parts)[]) {
      await stepOf(page, "ro", step).click();
      await expect(page.getByRole("heading", { level: 2, name: letters.ro.parts[step], exact: true })).toBeVisible();
      await noOverflow(page);
    }
    await stepOf(page, "ro", "opening").click();
    const [answers, text] = [letters.ro.answers, letters.ro.text].map((name) => page.getByRole("main").getByText(name, { exact: true }).first());
    const [left, right] = [(await answers.boundingBox())!, (await text.boundingBox())!];
    if (width >= 1024) expect(right.x, "side by side").toBeGreaterThan(left.x + 100);
    else expect(right.y, "one below the other").toBeGreaterThan(left.y + 40);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the picture of the letter stands still, with motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    const { save } = await signIn(page, "en");
    await save("opening", section(TEXT));
    await save("next", section(TEXT));
    await page.goto(LETTERS);
    await page.getByRole("main").getByRole("link", { name: NAME, exact: true }).click();
    // The list has the same picture with the same numbers, which goes away when the letter opens.
    await expect(stepOf(page, "en", "preview")).toBeVisible();
    const picture = page.getByTestId("letter-progress");
    await expect(picture).toHaveAttribute("data-written", "2");
    await expect(picture).toHaveAttribute("data-total", "5");
    await picture.scrollIntoViewIfNeeded();
    await page.waitForTimeout(reducedMotion === "reduce" ? 300 : 3_000);
    const first = await picture.screenshot();
    await page.waitForTimeout(500);
    expect((await picture.screenshot()).equals(first)).toBe(true);
  });
}
