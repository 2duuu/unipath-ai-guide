/**
 * Version 2 of the quiz from the first question to starting over, against a second real API that has
 * no QUIZ_VERSION, so the default, and invented program data (playwright.config.ts). The site's own proxy leads to
 * version 1, so this file sends the page's API requests to the second one.
 *
 * On desktop the whole journey uses only the keyboard; on mobile the screen is 360 px wide.
 * Contracts: docs/decisions/0018-quiz-v2-pages.md and, for comparing, 0019-quiz-v2-comparison.md. In English a free
 * student then has the saved quick quiz explained on the account page (0028-free-explanations.md).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import comparisonTexts from "../src/test/comparisonV2Text.json" with { type: "json" };
import type { V2Copy } from "../src/test/quizV2Copy";

const API = "http://127.0.0.1:8085";

interface Question {
  id: string; type: string; question: string; options: string[]; labels: Record<string, string>;
  levels?: string[]; range_labels?: Record<string, Record<string, string>>;
}
interface Texts {
  meta: { locale: string };
  quiz: Record<"previous" | "next" | "submit" | "universityResultsTitle" | "programResultsTitle" | "takeExtended", string> & {
    title: { initial: string; extended: string };
    v2: V2Copy;
  };
  comparison: Record<"editAnswers" | "startOver" | "add" | "scoreLabel", string> & {
    page: { tabs: { programs: string; universities: string } };
    open: Record<"programs" | "universities", (n: number, max: number) => string>;
    slots: { label: string; add: { programs: string } };
    universities: { matches: string };
  };
  explanation: Record<"explain" | "heading", string>;
}
/** The interface text. The path is a variable, because tsconfig.node.json does not know the "@" imports. */
async function textsIn(language: string): Promise<Texts> {
  const dictionary = `../src/i18n/${language}.ts`;
  return (await import(dictionary))[language];
}

type Answer = string | string[] | [string, string] | Record<string, string>;
/** By question ID. Every other question is skipped. */
const QUICK: Record<string, Answer> = {
  degree: "bachelor",
  fields: ["computing_it", "engineering"], // then the second one becomes the main one
  subjects: ["mathematics", "computer_science"],
  grades: { diploma: "ro_bac", range: "8_8.99" },
  budget: "up_to_10000",
  countries: ["RO", "DE"],
  languages: { ro: "native", en: "B2" },
};
const FULL: Record<string, Answer> = {
  class_size: "small",
  specialization: "electrical_electronics",
  place: "big_city",
  support: ["scholarship"],
};

const group = (page: Page, name: string) =>
  page.getByRole("group", { name, exact: true }).or(page.getByRole("radiogroup", { name, exact: true })).first();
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

/** How a student operates the page. */
interface Hands {
  press(target: Locator): Promise<void>;
  check(target: Locator): Promise<void>;
  /** The radio button at this position of its group. */
  pick(radios: Locator, position: number): Promise<void>;
  select(target: Locator, position: number): Promise<void>;
}
const pointer: Hands = {
  press: (target) => target.click(),
  check: (target) => target.check(),
  pick: (radios, position) => radios.nth(position).check(),
  select: async (target, position) => void (await target.selectOption({ index: position })),
};
const keyboard: Hands = {
  press: async (target) => {
    await tabTo(target);
    await target.page().keyboard.press("Enter");
  },
  check: async (target) => {
    await tabTo(target);
    await target.page().keyboard.press("Space");
    await expect(target).toBeChecked();
  },
  // Tab reaches a group's checked radio button, or its first one; the arrows move on and choose.
  pick: async (radios, position) => {
    const checked = await radios.evaluateAll((all) => all.findIndex((radio) => (radio as HTMLInputElement).checked));
    const start = Math.max(checked, 0);
    await tabTo(radios.nth(start));
    const { keyboard: keys } = radios.page();
    if (checked < 0) await keys.press("Space");
    for (let at = start; at < position; at++) await keys.press("ArrowDown");
    for (let at = start; at > position; at--) await keys.press("ArrowUp");
    await expect(radios.nth(position)).toBeChecked();
  },
  select: async (target, position) => {
    await tabTo(target);
    for (let at = 0; at < position; at++) await target.page().keyboard.press("ArrowDown");
  },
};

async function answer(page: Page, texts: Texts, hands: Hands, question: Question, value: Answer) {
  const { type, options, labels, levels, range_labels } = question;
  const inside = group(page, question.question);
  const box = (option: string) => inside.getByRole("checkbox", { name: labels[option], exact: true });
  if (type === "languages") {
    for (const [language, level] of Object.entries(value)) {
      const select = inside.getByRole("combobox", { name: labels[language], exact: true });
      await hands.select(select, levels!.indexOf(level) + 1);
      await expect.poll(() => select.evaluate((element) => (element as HTMLSelectElement).selectedIndex)).toBe(levels!.indexOf(level) + 1);
    }
  } else if (type === "grades") {
    const { diploma, range } = value as Record<string, string>;
    const kinds = Object.keys(range_labels!);
    await hands.pick(inside.getByRole("radio", { name: new RegExp(`^(${kinds.map((kind) => labels[kind]).join("|")})$`) }), options.indexOf(diploma));
    await hands.pick(group(page, texts.quiz.v2.gradeRange).getByRole("radio"), Object.keys(range_labels![diploma]).indexOf(range));
  } else if (Array.isArray(value)) {
    for (const option of value) await hands.check(box(option));
    if (type === "fields") await hands.pick(group(page, texts.quiz.v2.mainField).getByRole("radio"), 1);
  } else {
    await hands.pick(inside.getByRole("radio"), options.indexOf(value as string));
  }
}

for (const language of ["en", "ro"]) {
  test(`version 2 from the first question to starting over, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(180_000);
    const hands = isMobile ? pointer : keyboard;
    const texts = await textsIn(language);
    const { quiz, comparison } = texts;
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (/up_to_10000|8_8\.99|big_city/.test(message.text())) problems.push(message.text());
    });
    await page.route("**/api/**", (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: API + pathname + search });
    });
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    await page.evaluate((code) => {
      localStorage.clear();
      localStorage.setItem("unihub.language", code);
    }, language);

    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });
    /** The questions that the page receives when `act` runs. */
    const questionsAfter = async (kind: "initial" | "extended", act: () => Promise<unknown>): Promise<Question[]> => {
      const [reply] = await Promise.all([page.waitForResponse((each) => each.url().endsWith(`/api/questions/${kind}`) && each.ok()), act()]);
      return (await reply.json()).questions;
    };
    /** Answers the questions in `answers`, skips the others and submits. */
    const finish = async (questions: Question[], answers: Record<string, Answer>) => {
      expect(questions.map(({ id }) => id)).toEqual(expect.arrayContaining(Object.keys(answers)));
      for (const [index, question] of questions.entries()) {
        await expect(group(page, question.question)).toBeVisible();
        const isLast = index === questions.length - 1;
        if (question.id in answers) {
          if (!isLast) await expect(button(quiz.v2.skip)).toBeEnabled();
          await answer(page, texts, hands, question, answers[question.id]);
          await expect(button(isLast ? quiz.submit : quiz.next)).toBeEnabled();
        }
        await noOverflow(page);
        await hands.press(page.getByRole("button", { name: new RegExp(`^(${[quiz.v2.skip, quiz.next, quiz.submit].join("|")})$`) }));
      }
    };
    /** The results: explained, marked as invented, ranked, and each with its criteria. */
    const expectResults = async (title: string) => {
      await expect(heading(title)).toBeFocused();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.getByText(quiz.v2.scoreMeaning)).toBeVisible();
      await expect(page.getByText(quiz.v2.sampleNotice)).toBeVisible();
      const results = page.locator("ol > li").filter({ has: page.getByRole("heading") });
      expect(await results.count()).toBeGreaterThan(1);
      const pattern = new RegExp(quiz.v2.score(0).replace("0", "(\\d+)"));
      const scores = (await results.allInnerTexts()).map((text) => Number(pattern.exec(text)?.[1]));
      expect(scores.every((score) => score >= 0 && score <= 100)).toBe(true);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
      await expect(results.first().getByRole("table")).toBeHidden();
      await noOverflow(page);
      await hands.press(results.first().getByText(quiz.v2.allCriteria, { exact: true }));
      await expect(results.first().getByRole("table")).toBeVisible();
      await noOverflow(page);
    };

    const quick = await questionsAfter("initial", () => page.goto("/quiz"));
    await finish(quick, QUICK);
    await expectResults(quiz.universityResultsTitle);

    // Edit: the first answer is still there, and the last question is only reached by going on.
    await hands.press(button(comparison.editAnswers));
    await expect(heading(quiz.title.initial)).toBeFocused();
    const [degree] = quick;
    await expect(group(page, degree.question).getByRole("radio", { name: degree.labels.bachelor, exact: true })).toBeChecked();
    for (const question of quick) {
      await expect(group(page, question.question)).toBeVisible();
      await hands.press(page.getByRole("button", { name: new RegExp(`^(${[quiz.v2.skip, quiz.next, quiz.submit].join("|")})$`) }));
    }
    await expect(heading(quiz.universityResultsTitle)).toBeFocused();

    const full = await questionsAfter("extended", () => hands.press(button(quiz.takeExtended)));
    await expect(heading(quiz.title.extended)).toBeFocused();
    await finish(full, FULL);
    await expectResults(quiz.programResultsTitle);
    expect(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash).toBe("/quiz");

    await hands.press(button(comparison.startOver));
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const radios = group(page, degree.question).getByRole("radio");
      await expect(radios.first()).toBeVisible();
      for (const radio of await radios.all()) await expect(radio).not.toBeChecked();
      expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["unihub.language"]);
    }
    expect(problems).toEqual([]);
  });
}

for (const language of ["en", "ro"] as const) {
  test(`version 2's results are compared, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    const { quiz, comparison, explanation } = await textsIn(language);
    const texts = comparisonTexts[language];
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.route("**/api/**", (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: API + pathname + search });
    });
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    // A student with the package, which three programs need (docs/decisions/0027-free-and-full-comparison.md).
    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const account = await page.request.post(`${API}/api/auth/register`, {
      data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" },
    });
    const { access_token: token } = await account.json();
    const claimPackage = async (package_tier: string) => {
      const claim = await page.request.post(`${API}/api/user/claim-package`, {
        data: { package_tier }, headers: { Authorization: `Bearer ${token}` },
      });
      expect(claim.ok(), await claim.text()).toBe(true);
    };
    await claimPackage("decision_clarity");
    await page.addInitScript(([code, value]) => {
      localStorage.setItem("unihub.language", code);
      localStorage.setItem("access_token", value);
    }, [language, token]);

    const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });
    const forward = page.getByRole("button", { name: new RegExp(`^(${[quiz.v2.skip, quiz.next, quiz.submit].join("|")})$`) });
    /** Answers the questions that arrive when `act` runs, up to the results. */
    const take = async (kind: "initial" | "extended", answers: Record<string, Answer>, act: () => Promise<unknown>) => {
      const [reply] = await Promise.all([page.waitForResponse((each) => each.url().endsWith(`/api/questions/${kind}`) && each.ok()), act()]);
      for (const question of (await reply.json()).questions as Question[]) {
        await expect(group(page, question.question).or(page.getByRole("textbox", { name: question.question })).first()).toBeVisible();
        if (question.id in answers) await answer(page, { quiz } as Texts, pointer, question, answers[question.id]);
        await forward.click();
      }
      await expect(heading(kind === "initial" ? quiz.universityResultsTitle : quiz.programResultsTitle)).toBeVisible();
    };
    const add = (within: Page | Locator) => within.getByRole("button", { name: new RegExp(`^${comparison.add}: `) });
    const link = (kind: "programs" | "universities", n: number) => page.getByRole("link", { name: comparison.open[kind](n, 3), exact: true });
    const panel = page.getByRole("tabpanel");
    const articles = panel.getByRole("article");

    await take("initial", QUICK, () => page.goto("/quiz"));
    const universities = [];
    for (const position of [0, 1]) {
      const result = page.locator("ol > li").filter({ has: page.getByRole("heading") }).nth(position);
      universities.push(await result.getByRole("heading").innerText());
      await add(result).click();
    }
    await expect(link("universities", 2)).toHaveAttribute("href", "/compare?tab=universities");
    await noOverflow(page);

    await take("extended", FULL, () => page.getByRole("button", { name: quiz.takeExtended, exact: true }).click());
    const ranked = page.locator("ol > li").filter({ has: page.getByRole("heading") });
    const pattern = new RegExp(quiz.v2.score(0).replace("0", "(\\d+)"));
    const programs: { name: string; score: string }[] = [];
    for (const position of [0, 1]) {
      const result = ranked.nth(position);
      programs.push({ name: await result.getByRole("heading").innerText(), score: pattern.exec(await result.innerText())![1] });
      await add(result).click();
    }
    await add(page).last().click();
    await noOverflow(page);
    await link("programs", 3).click();

    await expect(page).toHaveURL(/\/compare$/);
    await expect(articles).toHaveCount(3);
    await expect(panel.getByText(quiz.v2.sampleNotice)).toBeVisible();
    for (const [position, { name, score }] of programs.entries()) {
      await expect(articles.nth(position)).toContainText(name);
      await expect(articles.nth(position)).toContainText(new RegExp(`${comparison.scoreLabel}:?\\s*${score}(?!\\d)`));
    }
    for (const article of await articles.all()) {
      for (const title of [texts.matches, texts.mismatches, texts.unknowns]) {
        await expect(article.getByRole("heading", { name: title, exact: true })).toBeVisible();
      }
      await expect(article).not.toContainText(/undefined|null|NaN/);
    }
    await expect(panel.getByText(texts.invented, { exact: true }).first()).toBeVisible();
    await noOverflow(page);
    if (isMobile) {
      const scroller = articles.first().locator("xpath=ancestor::*[@tabindex='0'][1]");
      expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    }

    // The universities chosen after the quick quiz are still there, with what the results hold for them.
    await page.getByRole("tab", { name: comparison.page.tabs.universities, exact: true }).click();
    await expect(articles).toHaveCount(2);
    for (const [position, name] of universities.entries()) {
      await expect(articles.nth(position)).toContainText(name);
      await expect(articles.nth(position).getByRole("heading", { name: comparison.universities.matches, exact: true })).toBeVisible();
    }
    await noOverflow(page);

    // The results stay in this tab, without the selection.
    await page.goto("/compare");
    await expect(page.getByRole("list", { name: comparison.slots.label, exact: true }).getByRole("listitem")).toHaveCount(3);
    await expect(panel.getByRole("button", { name: comparison.slots.add.programs })).toHaveCount(3);
    await noOverflow(page);

    // The quick quiz is saved in the account, and explained to a free student too. The other language is in the unit tests.
    if (language === "en") {
      await claimPackage("free");
      await page.goto("/account");
      // With the keyboard: on a phone the tabs are wider than the screen, where Playwright cannot tap them.
      await page.getByRole("tab").nth(1).focus();
      await page.keyboard.press("Enter");
      const explain = page.getByRole("button", { name: explanation.explain, exact: true });
      await expect(explain).toBeVisible(); // so that a missing button fails at once
      await explain.click();
      await expect(page.getByRole("heading", { name: explanation.heading, exact: true })).toBeFocused();
      for (const [position, name] of universities.entries()) {
        const about = panel.locator("li, article").filter({ has: page.getByRole("heading", { name }) });
        await expect(about).toContainText(String(position + 1));
        await expect(about).toContainText(quiz.v2.bestProgram(""));
        await expect(about).toContainText(quiz.v2.matches);
        await expect(about).toContainText(quiz.v2.sampleTag);
        await expect(about).not.toContainText(/undefined|null|NaN/);
      }
    }
    expect(problems).toEqual([]);
  });
}

test("version 2's text field shows the keyboard focus like the other controls", async ({ page }) => {
  const { quiz } = await textsIn("en");
  await page.route("**/api/**", (route) => {
    const { pathname, search } = new URL(route.request().url());
    return route.continue({ url: API + pathname + search });
  });
  await page.goto("/quiz");
  const forward = page.getByRole("button", { name: new RegExp(`^(${[quiz.v2.skip, quiz.submit].join("|")})$`) });
  const results = page.getByRole("heading", { level: 1, name: quiz.universityResultsTitle, exact: true });
  await expect(forward).toBeVisible();
  while (!(await results.isVisible())) {
    const progress = await page.locator(".progress-text").or(results).first().innerText();
    await forward.click();
    await expect(page.getByText(progress, { exact: true })).toBeHidden();
    await expect(forward.or(results)).toBeVisible();
  }
  await page.getByRole("button", { name: quiz.takeExtended, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: quiz.title.extended, exact: true })).toBeVisible();
  const field = page.locator(".quiz-container").getByRole("textbox");
  while (!(await field.isVisible())) {
    const progress = await page.locator(".progress-text").innerText();
    await forward.click();
    await expect(page.getByText(progress, { exact: true })).toBeHidden();
  }
  await page.getByRole("heading", { level: 1 }).focus();
  await tabTo(field);
  // A change of the border's colour alone is too faint (2.8:1 between the two colours).
  await expect.poll(() => field.evaluate((element) => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(element);
    return (outlineStyle !== "none" && parseFloat(outlineWidth) >= 2) || boxShadow !== "none";
  })).toBe(true);
});

for (const version of [1, 2]) {
  test(`version ${version} neither scrolls smoothly nor moves cards and buttons with reduced motion`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    const { quiz } = await textsIn("en");
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (version === 2) {
      await page.route("**/api/**", (route) => {
        const { pathname, search } = new URL(route.request().url());
        return route.continue({ url: API + pathname + search });
      });
    }
    await page.addInitScript(() => {
      const scrolls: string[] = [];
      Object.assign(window, { scrolls });
      const original = window.scrollTo;
      window.scrollTo = ((...args: [ScrollToOptions] | [number, number]) => {
        const given = args.length === 1 ? args[0].behavior : undefined;
        scrolls.push(given && given !== "auto" ? given : getComputedStyle(document.documentElement).scrollBehavior);
        (original as (...all: unknown[]) => void).apply(window, args);
      }) as typeof window.scrollTo;
    });
    /** Under the pointer, the target stays where it was. A touch screen has no pointer that hovers. */
    const expectStill = async (target: Locator) => {
      if (isMobile) return;
      await target.scrollIntoViewIfNeeded();
      const place = () => target.evaluate((element) => Math.round(element.getBoundingClientRect().y + window.scrollY));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(400); // longer than every transition
      const before = await place();
      await target.hover();
      await page.waitForTimeout(400);
      expect.soft(await place(), await target.innerText()).toBe(before);
    };

    await page.goto("/quiz");
    const results = page.getByRole("heading", { level: 1, name: quiz.universityResultsTitle, exact: true });
    const forward = page.locator(".nav-button.primary");
    const choices = page.locator(version === 1 ? ".option-button" : ".question-container label");
    await expect(choices.first()).toBeVisible();
    await expectStill(choices.first());
    for (let position = 1; !(await results.isVisible()); position++) {
      const progress = await page.locator(".progress-text").innerText();
      // Version 1 needs every answer, version 2 one, so that something is listed.
      if (version === 1 || position === 1) await choices.first().click();
      if (position === 1) await expectStill(forward);
      await forward.click();
      await expect(page.getByText(progress, { exact: true })).toBeHidden();
      await expect(forward.or(results)).toBeVisible();
    }
    await expectStill(page.locator(".match-card").first());
    await expectStill(page.locator(".action-button.primary").first());
    const scrolls = await page.evaluate(() => (window as unknown as { scrolls: string[] }).scrolls);
    expect(scrolls.length).toBeGreaterThan(0);
    expect(scrolls.filter((behavior) => behavior === "smooth")).toEqual([]);
  });
}
