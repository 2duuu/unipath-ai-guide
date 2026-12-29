/**
 * The training's page and the CV against the real API, in both languages (docs/decisions/0028-cv-and-letter-training.md and
 * 0029-cv-for-high-school-students.md). On desktop the first journey uses only the keyboard; on mobile the screen is 320 px wide. Also the help
 * with phrasing (0030), rephrasing and an interview with an AI that the browser imitates (0031, 0032), the CV beside the form, order and design, other widths, two tabs,
 * and the pictures with and without motion.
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
    for (const next of [parts.projects, parts.activities, parts.awards, parts.languages, parts.skills]) {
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

for (const language of ["en", "ro"] as const) {
  test(`the CV grows beside the form and gets its order and design, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const { parts, fields } = own;
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const input = (label: string) => main.getByLabel(label, { exact: true });
    const title = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
    const beside = main.getByRole("region", { name: own.sheet, exact: true });
    const edit = (name: string) => say(own.edit, { title: name });
    const { cv } = await signIn(page, language);
    const saved = async (part: string) => (await cv())[part]?.content;
    /** Looks at the CV: beside the form, or in the dialog of a small screen, which the keyboard closes. */
    const look = async (check: (sheet: Locator) => Promise<void>) => {
      await noOverflow(page);
      if (!isMobile) return check(beside);
      await expect(beside).toBeHidden();
      await button(own.showCv).click();
      const dialog = page.getByRole("dialog");
      await check(dialog);
      await noOverflow(page);
      // Radix ignores Escape until its layer has rendered once more, a few milliseconds after the dialog can be seen.
      // That render sets this inline style; the computed one can be the same before it.
      await expect(dialog).toHaveAttribute("style", /pointer-events:\s*auto/);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(button(own.showCv)).toBeFocused();
    };

    await page.goto(CV);
    await expect(title(parts.contact)).toBeVisible();
    if (!isMobile) await expect(button(own.showCv)).toBeHidden();
    await look(async (sheet) => {
      await expect(sheet.getByText(own.sheetEmpty).first()).toBeVisible();
      // The outline can be seen, and is nothing for a screen reader.
      await expect(sheet.getByText(all.en.parts.projects, { exact: true })).toBeVisible();
      await expect(sheet.getByRole("heading", { name: all.en.parts.projects })).toHaveCount(0);
      await expect(sheet.getByText(all.en.parts.awards, { exact: true })).toHaveCount(0);
    });
    await input(fields.contact.name).fill(NAME);
    await look(async (sheet) => {
      await expect(sheet.getByText(NAME)).toBeVisible();
      await expect.soft(sheet.getByText(own.sheetEmpty)).toHaveCount(0);
    });

    // A question helps, and a point leads to its field.
    await step(page, language, parts.projects).click();
    await expect(main.getByText(own.questions.projects[0])).toBeVisible();
    await button(own.anotherQuestion).click();
    await expect(main.getByText(own.questions.projects[1])).toBeVisible();
    await expect(input(fields.projects.details)).toHaveValue("");
    await expect(main.getByText(own.easyExamples.projects)).toBeVisible();
    await input(fields.projects.title).fill("Synthetic station");
    await main.getByRole("listitem").getByRole("button", { name: own.points.when[1] }).click();
    await expect(input(fields.projects.start)).toBeFocused();
    await page.keyboard.type("2025");
    await expect(main.getByText(own.points.when[0])).toBeVisible();
    await noOverflow(page);
    await step(page, language, parts.education).click();
    await input(fields.education.title).fill(SCHOOL);
    await step(page, language, parts.awards).click();
    await expect(main.getByText(own.noAwards)).toBeVisible();
    await input(fields.awards.title).fill("Synthetic olympiad");
    await expect(main.getByText(own.noAwards)).toHaveCount(0);

    // From the CV to the entry behind it.
    await look(async (sheet) => {
      for (const text of [NAME, SCHOOL, "Synthetic station", "Synthetic olympiad"]) await expect(sheet.getByText(text).first()).toBeVisible();
      await expect(sheet.getByText(own.onePage, { exact: true })).toBeVisible();
    });
    if (isMobile) await button(own.showCv).click();
    await (isMobile ? page.getByRole("dialog") : beside).getByRole("button", { name: edit("Synthetic station"), exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(title(parts.projects)).toBeVisible();
    await expect(input(fields.projects.title)).toBeFocused();
    await expect(input(fields.projects.title)).toHaveValue("Synthetic station");

    // Order, design and colour.
    await step(page, language, parts.preview).click();
    await expect(title(parts.preview)).toBeFocused();
    await expect(beside).toHaveCount(0);
    await expect(button(own.showCv)).toHaveCount(0);
    const education = main.getByRole("heading", { name: all.en.parts.education, exact: true });
    const colorOf = () => education.evaluate((element) => getComputedStyle(element).color);
    const blue = await colorOf();
    await main.getByRole("radio", { name: own.colors.burgundy, exact: true }).check({ force: true });
    await expect.poll(colorOf).not.toBe(blue);
    await main.getByRole("radio", { name: own.designs.classic, exact: true }).check({ force: true });
    await button(say(own.down, { section: parts.education })).focus();
    await page.keyboard.press("Enter");
    await expect(button(say(own.down, { section: parts.education }))).toBeFocused();
    await noOverflow(page);
    await expect.poll(() => saved("layout")).toEqual({
      order: ["projects", "education", "activities", "awards", "languages", "skills"], design: "classic", color: "burgundy",
    });

    // All of it stays after a reload, and is in the file.
    await page.reload();
    await step(page, language, parts.preview).click();
    await expect(main.getByRole("radio", { name: own.designs.classic, exact: true })).toBeChecked();
    await expect(main.getByRole("radio", { name: own.colors.burgundy, exact: true })).toBeChecked();
    const downloading = page.waitForEvent("download");
    await button(own.download).click();
    const text = pdfText(await readPdf(await readFile(await (await downloading).path())));
    const places = [NAME, all.en.parts.projects, "Synthetic station", all.en.parts.education, SCHOOL, all.en.parts.awards, "Synthetic olympiad"].map((each) => text.indexOf(squash(each)));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const missing of [all.en.parts.activities, all.en.parts.skills]) expect(text).not.toContain(missing);
    for (const question of own.questions.projects) expect(text).not.toContain(squash(question));
    expect(JSON.stringify(await cv())).not.toContain(own.questions.projects[1]);
  });
}

/** An activity with three ideas: what to do with the first and the second one, and what then stands in the field. */
const PHRASING = {
  en: {
    title: "Football team", details: "Responsible for 2 teams. Played very often. Bought things.", quotes: ["Responsible for", "very", "things"],
    instead: ["Trained", "quite"], result: "Trained 2 teams. Played quite often. Bought things.", last: "shirts",
  },
  ro: {
    title: "Echipa de fotbal", details: "Responsabil de 2 echipe. Am jucat foarte des. Am strâns lucruri.", quotes: ["Responsabil de", "foarte", "lucruri"],
    instead: ["Am antrenat", "destul de"], result: "Am antrenat 2 echipe. Am jucat destul de des. Am strâns lucruri.", last: "tricouri",
  },
};
for (const language of ["en", "ro"] as const) {
  test(`help with the phrasing of an activity, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const { title, details, quotes, instead, result, last } = PHRASING[language];
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const field = main.getByLabel(own.fields.activities.details, { exact: true });
    const tab = (name: keyof typeof own.phrasing.tabs) => main.getByRole("tab", { name: own.phrasing.tabs[name], exact: true });
    const panel = main.getByRole("tabpanel");
    const { ideas } = own.phrasing;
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
    const quoted = (n: number, total: number, text: string) => Promise.all([
      expect(main.getByText(say(ideas.count, { n, total }), { exact: true })).toBeVisible(),
      expect(main.locator("q, p, blockquote").filter({ hasText: new RegExp(`^\\s*[„“"]?${text}[”"]?\\s*$`) }).first()).toBeVisible(),
    ]);
    /** Goes to the words in the field, and writes others over them. */
    const replace = async (text: string, other: string) => {
      await press(button(ideas.show));
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport();
      expect(await field.evaluate((element: HTMLTextAreaElement) => element.value.slice(element.selectionStart, element.selectionEnd))).toBe(text);
      await page.keyboard.type(other);
    };

    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { cv } = await signIn(page, language);
    await page.goto(CV);
    await step(page, language, own.parts.activities).click();
    await expect(main.getByText(own.questions.activities[0])).toBeVisible();
    await expect(main.getByText(ideas.title, { exact: true })).toHaveCount(0);
    await typeInto(main.getByLabel(own.fields.activities.title, { exact: true }), title);
    await expect(main.getByText(say(own.phrasing.topic, { topic: own.phrasing.sport }), { exact: true })).toBeVisible();
    await expect(main.getByText(own.questions.activities[0])).toHaveCount(0);
    await typeInto(field, details);
    await expect(main.getByText(ideas.title, { exact: true })).toBeVisible();
    await noOverflow(page);

    // The three tabs.
    if (!isMobile) await tabTo(tab("question"));
    for (const [name, text] of [["ways", own.phrasing.waysHint], ["example", own.example]] as const) {
      if (isMobile) await tab(name).click();
      else {
        await page.keyboard.press("ArrowRight");
        await expect(tab(name)).toBeFocused();
      }
      await expect(tab(name)).toHaveAttribute("aria-selected", "true");
      await expect(panel).toHaveCount(1);
      await expect(panel).toContainText(text);
      await noOverflow(page);
      for (const each of [...await main.getByRole("tab").all(), panel, button(ideas.show), button(ideas.next)]) {
        const box = (await each.boundingBox())!;
        expect.soft(box.x, await each.innerText()).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, await each.innerText()).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    }

    // One idea after the other, until none is left.
    await quoted(1, 3, quotes[0]);
    await press(button(ideas.next));
    await quoted(2, 3, quotes[1]);
    await replace(quotes[1], instead[1]);
    await quoted(2, 2, quotes[2]);
    await press(button(ideas.next));
    await quoted(1, 2, quotes[0]);
    await replace(quotes[0], instead[0]);
    await quoted(1, 1, quotes[2]);
    await expect(button(ideas.next)).toHaveCount(0);
    await expect(field).toHaveValue(result);
    await replace(quotes[2], last);
    await expect(main.getByText(ideas.none, { exact: true })).toBeVisible();
    await expect(button(ideas.show)).toHaveCount(0);
    await expect(field).toBeFocused();
    await noOverflow(page);
    await expect(tab("example")).toHaveAttribute("aria-selected", "true");
    // Only what the student typed is saved.
    await expect.poll(async () => (await cv()).activities?.content).toEqual([{ title, place: "", start: "", end: "", details: result.replace(quotes[2], last) }]);
  });
}

/** What a student writes, what the AI of this test asks and answers, and what they answer. */
const REPHRASING = {
  en: {
    title: "Programming club", details: "I enjoy programming in the club", question: "What did you build, and who used it?", answer: "a site for the chess club, 30 members",
    suggestions: ["Built the chess club's website, used by 30 members.", "Programmed a site for the 30 members of the chess club, together with the others in the programming club."],
  },
  ro: {
    title: "Clubul de programare", details: "Îmi place să programez la club", question: "Ce ai construit și cine a folosit?", answer: "un site pentru clubul de șah, 30 de membri",
    suggestions: ["Am construit site-ul clubului de șah, folosit de 30 de membri.", "Am programat un site pentru cei 30 de membri ai clubului de șah, împreună cu ceilalți de la clubul de programare."],
  },
};
for (const language of ["en", "ro"] as const) {
  // The browser answers instead of the server, which has no AI here. No service is ever called.
  test(`rephrasing with AI, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const text = own.rephrase;
    const { title, details, question, answer, suggestions } = REPHRASING[language];
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const field = main.getByLabel(own.fields.activities.details, { exact: true });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    const typeInto = async (target: Locator, value: string) => {
      if (isMobile) return target.fill(value);
      await tabTo(target);
      await page.keyboard.type(value);
    };
    /** The whole element is on the screen from left to right. */
    const fits = async (...targets: Locator[]) => {
      await noOverflow(page);
      for (const each of targets) {
        const box = (await each.boundingBox())!;
        expect.soft(box.x, await each.innerText()).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, await each.innerText()).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    };

    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { cv } = await signIn(page, language);
    const asked: unknown[] = [];
    await page.route("**/api/training", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), rephrase: { service: "Synthetic Cloud" } } });
    });
    await page.route("**/api/training/rephrase", async (route) => {
      const body = route.request().postDataJSON();
      asked.push(body);
      const isAnswered = body.answers.length > 0;
      await route.fulfill({ json: { question: isAnswered ? null : question, suggestions: isAnswered ? suggestions : [], fallback_reason: null } });
    });

    await page.goto(CV);
    await step(page, language, own.parts.activities).click();
    await typeInto(main.getByLabel(own.fields.activities.title, { exact: true }), title);
    // The title is enough for this part, but there is nothing to rephrase yet.
    await expect(main.getByRole("heading", { name: text.title, exact: true })).toBeVisible();
    await expect(button(text.start)).toHaveCount(0);
    await typeInto(field, details);
    await expect(main.getByRole("heading", { name: text.title, exact: true })).toBeVisible();
    await expect(main.getByText(say(text.notice, { service: "Synthetic Cloud" }))).toBeVisible();
    await fits(button(text.start));
    expect(asked).toEqual([]);

    await press(button(text.start));
    const input = main.getByRole("textbox", { name: question, exact: true });
    await expect(input).toBeFocused();
    await expect(input).toBeInViewport();
    await fits(input, button(text.continue), button(text.skip));
    await page.keyboard.type(answer);
    await press(button(text.continue));
    await expect(main.getByRole("heading", { name: text.title, exact: true })).toBeFocused();
    for (const suggestion of suggestions) {
      await expect(main.getByText(suggestion, { exact: true })).toBeVisible();
      await fits(main.getByText(suggestion, { exact: true }));
    }
    await expect(main.getByText(text.check, { exact: true })).toBeVisible();
    await expect(field).toHaveValue(details);
    const entry = { section: "activities", title, text: details, language };
    expect(asked).toEqual([{ ...entry, answers: [] }, { ...entry, answers: [{ question, answer }] }]);

    // One version is used, taken back, and used again.
    const saved = async () => (await cv()).activities?.content[0].details;
    const use = main.getByRole("button", { name: text.use }).first();
    await fits(use, button(text.again));
    await press(use);
    await expect(field).toHaveValue(suggestions[0]);
    await expect(button(text.undo)).toBeFocused();
    await expect(button(text.undo)).toBeInViewport();
    await fits(button(text.undo));
    await expect.poll(saved).toBe(suggestions[0]);
    await press(button(text.undo));
    await expect(field).toHaveValue(details);
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    await expect(button(text.undo)).toHaveCount(0);
    await expect.poll(saved).toBe(details);

    await press(button(text.start));
    await expect(input).toBeFocused();
    await press(button(text.skip));
    await press(use);
    await expect(field).toHaveValue(suggestions[0]);
    expect(asked.slice(2)).toEqual([{ ...entry, answers: [] }, { ...entry, answers: [{ question, answer: "" }] }]);
    await expect.poll(saved).toBe(suggestions[0]);
    await page.reload();
    await step(page, language, say(own.written, { step: own.parts.activities })).click();
    await expect(field).toHaveValue(suggestions[0]);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]))).not.toMatch(/chess|șah/iu);
  });
}

/** The entry has only a title. The AI asks the first question, the site the second one, and then the student wants the versions. */
const INTERVIEW = {
  en: { question: "What did you build in the club?", answer: ["a site for the chess club", "with two friends"], more: "30 members use it" },
  ro: { question: "Ce ai construit la club?", answer: ["un site pentru clubul de șah", "cu doi prieteni"], more: "îl folosesc 30 de membri" },
};
for (const language of ["en", "ro"] as const) {
  // The browser answers instead of the server, which has no AI here. No service is ever called.
  test(`an interview for an entry with only a title, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const own = all[language];
    const text = own.rephrase;
    const { title, suggestions } = REPHRASING[language];
    const { question, answer, more } = INTERVIEW[language];
    const { amount, change } = text.interview.questions;
    const main = page.getByRole("main");
    const button = (name: string) => main.getByRole("button", { name, exact: true });
    const field = main.getByLabel(own.fields.activities.details, { exact: true });
    const heading = main.getByRole("heading", { name: text.title, exact: true });
    const input = (name: string) => main.getByRole("textbox", { name, exact: true });
    const press = async (target: Locator) => {
      if (isMobile) return target.click();
      await tabTo(target);
      await page.keyboard.press("Enter");
    };
    /** The whole element is on the screen from left to right, and big enough for a finger. */
    const fits = async (...targets: Locator[]) => {
      await noOverflow(page);
      for (const each of targets) {
        const box = (await each.boundingBox())!;
        const name = await each.innerText();
        expect.soft(box.x, name).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, name).toBeLessThanOrEqual(page.viewportSize()!.width);
        expect.soft(box.height, name).toBeGreaterThanOrEqual(24);
      }
    };

    if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
    const { cv } = await signIn(page, language);
    const asked: unknown[] = [];
    await page.route("**/api/training", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), rephrase: { service: "Synthetic Cloud" } } });
    });
    await page.route("**/api/training/interview", async (route) => {
      const body = route.request().postDataJSON();
      asked.push(body);
      const nothing = { question: null, about: null, suggestions: [], fallback_reason: null };
      const next = body.write ? { suggestions } : [{ about: "part", question }, { about: "amount" }, { about: "change" }][body.answers.length];
      await route.fulfill({ json: { ...nothing, ...next } });
    });

    await page.goto(CV);
    await step(page, language, own.parts.activities).click();
    const name = main.getByLabel(own.fields.activities.title, { exact: true });
    if (isMobile) await name.fill(title);
    else {
      await tabTo(name);
      await page.keyboard.type(title);
    }
    await expect(heading).toBeVisible();
    await expect(main.getByText(text.interview.hint, { exact: true })).toBeVisible();
    await expect(button(text.start)).toHaveCount(0);
    await fits(button(text.interview.start));
    expect(asked).toEqual([]);

    // The question of the AI, with an answer of two lines.
    await press(button(text.interview.start));
    await expect(input(question)).toBeFocused();
    await expect(input(question)).toBeInViewport();
    await expect(main.getByText(say(text.interview.progress, { n: 1 }), { exact: true })).toBeVisible();
    await expect(button(text.interview.write)).toHaveCount(0);
    await fits(input(question), button(text.continue), button(text.skip));
    await page.keyboard.type(answer[0]);
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type(answer[1]);
    await expect(input(question)).toHaveValue(answer.join("\n"));
    expect(asked).toHaveLength(1);
    await page.keyboard.press("Enter");

    // The site's own questions: one skipped, one with what is only typed.
    await expect(input(amount)).toBeFocused();
    await expect(input(amount)).toBeInViewport();
    await expect(input(amount)).toHaveValue("");
    await expect(main.getByText(say(text.interview.progress, { n: 2 }), { exact: true })).toBeVisible();
    await fits(input(amount), button(text.continue), button(text.skip), button(text.interview.write));
    await press(button(text.skip));
    await expect(input(change)).toBeFocused();
    await page.keyboard.type(more);
    await press(button(text.interview.write));

    await expect(heading).toBeFocused();
    for (const suggestion of suggestions) await expect(main.getByText(suggestion, { exact: true })).toBeVisible();
    await expect(main.getByText(text.check, { exact: true })).toBeVisible();
    const request = { section: "activities", title, text: "", language, ask_in: language, write: false };
    const first = { about: "part", question, answer: answer.join("\n") };
    const second = { about: "amount", question: amount, answer: "" };
    expect(asked).toEqual([
      { ...request, answers: [] }, { ...request, answers: [first] }, { ...request, answers: [first, second] },
      { ...request, answers: [first, second, { about: "change", question: change, answer: more }], write: true },
    ]);

    // One version is used, taken back, and used again.
    const saved = async () => (await cv()).activities?.content[0].details;
    const use = main.getByRole("button", { name: text.use }).first();
    await fits(use, button(text.again));
    await press(use);
    await expect(field).toHaveValue(suggestions[0]);
    await expect(button(text.undo)).toBeFocused();
    await expect.poll(saved).toBe(suggestions[0]);
    await press(button(text.undo));
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect.poll(saved).toBe("");

    await press(button(text.interview.start));
    await expect(input(question)).toBeFocused();
    await page.keyboard.type(answer[0]);
    await press(button(text.continue));
    await expect(input(amount)).toBeFocused();
    await press(button(text.interview.write));
    await press(use);
    await expect.poll(saved).toBe(suggestions[0]);
    await page.reload();
    await step(page, language, say(own.written, { step: own.parts.activities })).click();
    await expect(field).toHaveValue(suggestions[0]);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]))).not.toMatch(/chess|șah/iu);
  });
}

for (const [width, isBeside] of [[1023, false], [1024, true], [1440, true]] as const) {
  test(`the CV ${isBeside ? "stays in view beside the form" : "is behind a button"} on a screen of ${width} px`, async ({ page, isMobile }) => {
    test.skip(isMobile, "it sets the width itself");
    await page.setViewportSize({ width, height: 800 });
    const { save } = await signIn(page, "en");
    const own = all.en;
    await save("education", Array.from({ length: 20 }, (_, index) => ({ ...ENTRY, title: `${SCHOOL} ${index + 1}` })));
    await page.goto(CV);
    await step(page, "en", say(own.written, { step: own.parts.education })).click();
    const main = page.getByRole("main");
    const beside = main.getByRole("region", { name: own.sheet, exact: true });
    const show = main.getByRole("button", { name: own.showCv, exact: true });
    await noOverflow(page);
    if (!isBeside) {
      await expect(show).toBeVisible();
      await expect(beside).toBeHidden();
      return;
    }
    await expect(show).toBeHidden();
    const field = main.getByLabel(own.fields.education.title, { exact: true });
    const [form, sheet] = [(await field.boundingBox())!, (await beside.boundingBox())!];
    expect(form.x + form.width <= sheet.x || sheet.x + sheet.width <= form.x, "side by side").toBe(true);
    const next = main.getByRole("button", { name: own.next, exact: true });
    await next.scrollIntoViewIfNeeded();
    await expect(next).toBeInViewport();
    await expect(beside).toBeInViewport();
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`what was changed is marked for a moment on the CV, with motion: ${reducedMotion}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the CV is in a dialog there");
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.emulateMedia({ reducedMotion });
    const { save } = await signIn(page, "en");
    const own = all.en;
    await save("projects", [{ ...ENTRY, start: "", details: "Synthetic" }]);
    await page.goto(CV);
    await step(page, "en", say(own.written, { step: own.parts.projects })).click();
    const main = page.getByRole("main");
    const beside = main.getByRole("region", { name: own.sheet, exact: true });
    await expect(beside.getByText(SCHOOL).first()).toBeVisible();
    await page.waitForTimeout(3_000); // whatever moves at first is over
    await main.getByLabel(own.fields.projects.start, { exact: true }).fill("2025");
    await expect(beside).toContainText("2025");
    if (reducedMotion === "reduce") {
      const moving = () => main.evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) =>
        animation.playState === "running" && Number(animation.effect!.getComputedTiming().endTime) > 20).length);
      expect(await moving(), "neither the mark nor the tick of the point moves").toBe(0);
    }
    const now = await beside.screenshot();
    await page.waitForTimeout(4_000);
    expect((await beside.screenshot()).equals(now), "it looks the same later").toBe(reducedMotion === "reduce");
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
