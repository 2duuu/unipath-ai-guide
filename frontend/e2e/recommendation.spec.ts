/**
 * The help with the recommendation letter against the real API, in both languages (docs/decisions/0034-recommendation-letter.md). On desktop the journey
 * uses only the keyboard; on mobile the screen is 320 px wide. Also the draft that a teacher signs, and every step at other
 * widths, with long texts. All texts are invented.
 */
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import documents from "../src/test/documentsText.json" with { type: "json" };
import letters from "../src/test/lettersText.json" with { type: "json" };
import { pdfText, readPdf, squash } from "../src/test/readFiles";
import requests from "../src/test/recommendationsText.json" with { type: "json" };
import all from "../src/test/trainingText.json" with { type: "json" };

type Language = keyof typeof requests;
type Step = keyof typeof requests.en.parts;
type Way = keyof typeof requests.en.ways;
/** Who writes the letter, and the steps that this has. */
const STEPS: Record<Way, Step[]> = { teacher: ["teacher", "facts", "request", "preview"], draft: ["teacher", "draft", "preview"] };
const RECOMMENDATIONS = "/cv-and-letter-training/recommendation-letter";
const PROGRAM = { program_name: "Robotics", university_name: "Academy" };
const NAME = `${PROGRAM.program_name}, ${PROGRAM.university_name}`;
const TEACHER = "Prof. Synthetic", KNOWN = "Synthetic soldering", WORK = "Synthetic radio", STUDENT = "Ana Synthetic";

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
    save: (part: string, content: object) => send("PUT", `/api/training/recommendations/${id}/${part}`, { content, revision: null }, token),
    request: async () => (await (await page.request.get("/api/training", { headers: { Authorization: `Bearer ${token}` } })).json()).recommendations[id],
  };
}
const stepOf = (page: Page, language: Language, step: Step) => {
  const name = requests[language].parts[step];
  const steps = page.getByRole("navigation", { name: requests[language].steps, exact: true });
  return steps.getByRole("button", { name, exact: true }).or(steps.getByRole("button", { name: say(all[language].written, { step: name }), exact: true }));
};

for (const language of ["en", "ro"] as const) {
  test(`a student prepares a request for a recommendation letter, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = requests[language], letter = letters[language], cv = all[language];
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
    const open = async (step: Step) => {
      if (!isMobile) await page.getByRole("heading", { level: 1 }).focus(); // back to the top, as Shift and Tab would
      await press(stepOf(page, language, step));
      await expect(title(own.parts[step])).toBeFocused();
      await noOverflow(page);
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
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { add, request } = await signIn(page, language);
    await add("/api/application-documents", { documents: [{ kind: "recommendation_letter" }] });

    // From the checklist to the request of this application, and whom to ask.
    await page.goto("/documents");
    await press(page.getByRole("link", { name: own.fromDocuments, exact: true }));
    await expect(page).toHaveURL(new RegExp(`${RECOMMENDATIONS}$`));
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(main.getByText(say(letter.for, { program: PROGRAM.program_name, university: PROGRAM.university_name }))).toBeVisible();
    await expect(title(own.parts.teacher)).toBeVisible();
    await noOverflow(page);
    await typeInto(input(own.teacher.name), TEACHER);
    await typeInto(input(own.teacher.know), KNOWN);
    await expect(main.getByText(cv.savedNow, { exact: true })).toBeVisible();
    await expect(main.getByText(say(own.progress, { n: 1, total: 3 }))).toBeVisible();
    await expect.poll(async () => (await request())?.teacher?.content).toEqual({ way: "teacher", language: "ro", name: TEACHER, subject: "", know: KNOWN });

    // Everything is there after the site is loaded again. By way of another page, because a reload alone may keep the request open.
    await page.goto("/documents");
    await page.goto(RECOMMENDATIONS);
    await press(main.getByRole("link", { name: NAME, exact: true }));
    await expect(title(own.parts.facts)).toBeVisible();
    await press(button(letter.fill));
    await expect(input(own.facts.program)).toHaveValue(PROGRAM.program_name);
    await typeInto(input(own.facts.name), STUDENT);
    await typeInto(input(own.facts.work), WORK);
    await expect(main.getByText(cv.savedNow, { exact: true })).toBeVisible();

    // The ready message, in Romanian for the teacher in both runs.
    await open("request");
    await press(button(own.ready));
    const message = say(requests.ro.message, { ...requests.ro.gaps, teacher: TEACHER, name: STUDENT, program: PROGRAM.program_name, university: PROGRAM.university_name });
    await expect(input(own.request)).toBeFocused();
    await expect(input(own.request)).toHaveValue(message);
    await expect.poll(async () => (await request())?.request?.content.text).toBe(message);

    // The preview, the copied message and the file.
    await open("preview");
    await expect(button(say(letter.placeholder, { text: requests.ro.why }))).toBeVisible();
    await expect(main.getByText(own.rule)).toBeVisible();
    await press(button(own.copyMessage));
    await expect(main.getByText(own.copied, { exact: true })).toBeVisible();
    expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(message);
    if (!isMobile) await title(own.parts.preview).focus();
    const downloading = page.waitForEvent("download");
    await press(button(cv.download));
    const file = await downloading;
    expect(file.suggestedFilename()).toBe(requests.ro.file);
    const pdf = pdfText(await readPdf(await readFile(await file.path())));
    for (const part of [requests.ro.sheet.title, STUDENT, NAME, requests.ro.sheet.work, WORK]) expect(pdf).toContain(squash(part));
    for (const absent of [KNOWN, "UniHub"]) expect(pdf).not.toContain(squash(absent));
    await noOverflow(page);

    // Deleting it leaves the application and its checklist as they were.
    if (!isMobile) await title(own.parts.preview).focus();
    await press(button(own.delete));
    await expect(main.getByText(cv.deleted, { exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: NAME, exact: true })).toBeVisible();
    await expect(main.getByText(own.notStarted)).toBeVisible();
    expect(await request()).toBeUndefined();
    await page.goto("/documents");
    const status = page.getByRole("combobox", { name: `${documents[language].status}: ${documents[language].kinds.recommendation_letter}`, exact: true });
    await expect(status.locator("option:checked")).toHaveText(documents[language].statuses.todo);

    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, document.title]))).not.toContain("Synthetic");
    expect(problems).toEqual([]);
  });
}

test("a student writes a draft that the teacher signs", async ({ page, isMobile }) => {
  const own = requests.en, letter = letters.en, cv = all.en;
  const main = page.getByRole("main");
  const button = (name: string) => main.getByRole("button", { name, exact: true });
  const input = (name: string) => main.getByRole("textbox", { name, exact: true });
  const way = (name: Way) => main.getByRole("radio", { name: own.ways[name], exact: true });
  const progress = (n: number, total: number) => main.getByText(say(own.progress, { n, total }));
  const open = async () => {
    await page.goto(RECOMMENDATIONS);
    await main.getByRole("link", { name: NAME, exact: true }).click();
  };
  page.on("dialog", (dialog) => dialog.accept());
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  const { save, request } = await signIn(page, "en");
  await save("request", { text: "Synthetic message" });

  // The choice, on desktop with the arrow keys.
  await open();
  await expect(way("teacher")).toBeChecked();
  if (isMobile) await way("draft").check();
  else {
    await tabTo(way("teacher"));
    await page.keyboard.press("ArrowDown");
    await expect(way("draft")).toBeFocused();
  }
  await expect(way("draft")).toBeChecked();
  await expect.poll(async () => (await request()).teacher?.content.way).toBe("draft");
  await input(own.teacher.name).fill(TEACHER);

  // The draft, still there after the site is loaded again.
  await stepOf(page, "en", "draft").click();
  for (const sentence of own.beforeRules) await expect(main.getByText(sentence)).toBeVisible();
  await noOverflow(page);
  await input(own.draft.name).fill(STUDENT);
  await input(own.draft.position).fill("Synthetic position");
  await input(own.draft.example).fill(WORK);
  await expect(progress(2, 2)).toBeVisible();
  await expect.poll(async () => (await request()).draft?.content)
    .toEqual({ language: "en", name: STUDENT, position: "Synthetic position", greeting: "", knows: "", example: WORK, strengths: "", fit: "", closing: "" });
  await page.goto("/documents");
  await open();
  await expect(way("draft")).toBeChecked();

  // The letter, copied and as a file.
  await expect(page.getByRole("heading", { level: 2, name: own.parts.preview, exact: true })).toBeVisible();
  await expect(button(say(own.notWritten, { text: own.draft.knows }))).toBeVisible();
  await expect(main.getByText(own.draftRule)).toBeVisible();
  await noOverflow(page);
  const parts = [say(own.letterFor, { name: STUDENT }), NAME, WORK, TEACHER, "Synthetic position"];
  await button(own.copyDraft).click();
  await expect(main.getByText(own.copied, { exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  for (const part of parts) expect(copied).toContain(part);
  const downloading = page.waitForEvent("download");
  await button(cv.download).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe(own.draftFile);
  const pdf = pdfText(await readPdf(await readFile(await file.path())));
  for (const part of parts) expect(pdf).toContain(squash(part));
  expect(pdf).not.toMatch(/unihub|draft/i);

  // The other way has kept its message, and deleting takes everything.
  await way("teacher").check();
  await expect(progress(2, 3)).toBeVisible();
  await expect(main.getByText("Synthetic message")).toBeVisible();
  await button(own.delete).click();
  await expect(main.getByText(cv.deleted, { exact: true })).toBeVisible();
  expect(await request()).toBeUndefined();
});

test("every step fits screens of 320, 768 and 1024 px, with long texts", async ({ page }) => {
  const { save } = await signIn(page, "ro");
  const long = "Synthetic".repeat(20);
  await save("teacher", { way: "teacher", language: "ro", name: long, subject: long, know: long });
  await save("facts", Object.fromEntries(Object.keys(requests.ro.facts).map((name) => [name, long])));
  await save("request", { text: `${long} [${long}]` });
  await save("draft", { ...Object.fromEntries(Object.keys(requests.ro.draft).map((name) => [name, long])), language: "ro" });
  await page.goto(RECOMMENDATIONS);
  await page.getByRole("main").getByRole("link", { name: NAME, exact: true }).click();
  for (const way of ["teacher", "draft"] as const) {
    await page.getByRole("radio", { name: requests.ro.ways[way], exact: true }).check();
    for (const width of [320, 768, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      for (const step of STEPS[way]) {
        await stepOf(page, "ro", step).click();
        await expect(page.getByRole("heading", { level: 2, name: requests.ro.parts[step], exact: true })).toBeVisible();
        await noOverflow(page);
      }
    }
  }
});
