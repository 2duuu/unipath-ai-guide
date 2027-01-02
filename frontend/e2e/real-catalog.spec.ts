/**
 * The website as students get it: its own catalog of real programs, without invented values, on a third real API (playwright.config.ts).
 * The site's proxy leads to version 1 with the test catalog, so this file sends the page's API requests to the third one.
 *
 * A quiz with a country, two compared programs, and a deadline with its source. The programs are whatever the catalog holds, so
 * nothing here names one. Contract: docs/decisions/0037-real-programs-in-the-catalog.md and 0042
 */
import { expect, test, type Page } from "@playwright/test";
import comparisonText from "../src/test/comparisonV2Text.json" with { type: "json" };
import countedText from "../src/test/countedText.json" with { type: "json" };
import realFacts from "../src/test/realFactsText.json" with { type: "json" };

const API = "http://127.0.0.1:8086";

interface Question { id: string; question: string; labels: Record<string, string> }
interface Fact { value: unknown; status: string; source_url: string | null }
interface Program { program_id: number; program_name: string; university_name: string; facts: Record<string, Fact> }
interface Texts {
  quiz: Record<"next" | "submit" | "universityResultsTitle" | "programResultsTitle" | "takeExtended", string> & {
    v2: { skip: string; sampleNotice: string; sampleTag: string };
  };
  comparison: { add: string; unknown: string; facts: Record<string, string>; open: { programs: (n: number, max: number) => string } };
}
/** The interface text. The path is a variable, because tsconfig.node.json does not know the "@" imports. */
async function textsIn(language: string): Promise<Texts> {
  const dictionary = `../src/i18n/${language}.ts`;
  return (await import(dictionary))[language];
}
const group = (page: Page, name: string) =>
  page.getByRole("group", { name, exact: true }).or(page.getByRole("radiogroup", { name, exact: true }))
    .or(page.getByRole("textbox", { name, exact: true })).first();
const noOverflow = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const STUDENTS = [
  { language: "en", code: "NL", country: "Netherlands", shown: /Netherlands/ },
  { language: "ro", code: "DE", country: "Germany", shown: /Germania/ },
] as const;

for (const { language, code, country, shown } of STUDENTS) {
  test(`a student who prefers ${country} finds and compares real programs, in ${language}`, async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    const { quiz, comparison } = await textsIn(language);
    const real = realFacts[language];
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.route("**/api/**", (route) => {
      const { pathname, search } = new URL(route.request().url());
      return route.continue({ url: API + pathname + search });
    });
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    // Comparing two programs needs a free account (docs/decisions/0040-two-packages.md).
    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const account = await page.request.post(`${API}/api/auth/register`, {
      data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" },
    });
    expect(account.ok(), await account.text()).toBe(true);
    const { access_token: token } = await account.json();
    await page.addInitScript(([code, value]) => {
      localStorage.setItem("unihub.language", code);
      localStorage.setItem("access_token", value);
    }, [language, token]);

    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const forward = page.getByRole("button", { name: new RegExp(`^(${[quiz.v2.skip, quiz.next, quiz.submit].join("|")})$`) });
    /** Answers the questions in `answers` with one option each, skips the others, and gives the results that the page received. */
    const take = async (kind: "initial" | "extended", answers: Record<string, string>, act: () => Promise<unknown>) => {
      const [asked] = await Promise.all([page.waitForResponse((each) => each.url().endsWith(`/api/questions/${kind}`) && each.ok()), act()]);
      const { questions } = await asked.json() as { questions: Question[] };
      const submitted = page.waitForResponse((each) => each.url().endsWith(`/api/submit/${kind}`) && each.ok());
      for (const { id, question, labels } of questions) {
        const inside = group(page, question);
        await expect(inside).toBeVisible();
        if (id in answers) {
          const name = labels[answers[id]];
          await inside.getByRole("radio", { name, exact: true }).or(inside.getByRole("checkbox", { name, exact: true })).check();
        }
        await forward.click();
      }
      const title = kind === "initial" ? quiz.universityResultsTitle : quiz.programResultsTitle;
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      return (await submitted).json();
    };
    const results = page.locator("ol > li").filter({ has: page.getByRole("heading") });
    /** The best ones are in the country that the student prefers, and nothing is invented. */
    const expectResults = async () => {
      await expect(results.first()).toContainText(shown);
      expect(await results.count()).toBeGreaterThan(1);
      for (const words of [quiz.v2.sampleNotice, quiz.v2.sampleTag]) await expect(page.getByText(words, { exact: true })).toHaveCount(0);
      await noOverflow(page);
    };

    await take("initial", { degree: "bachelor", countries: code }, () => page.goto("/quiz"));
    await expectResults();
    const full = await take("extended", {}, () => button(quiz.takeExtended).click());
    await expectResults();

    // Two programs with a known deadline and our reading of theory and practice, from those that the page shows.
    const compared = (full.comparison.programs as Program[])
      .filter(({ facts }) => facts.application_deadlines.value && facts.theory_practice.status === "our_reading").slice(0, 2);
    expect(compared, "two recommended programs have a known deadline and our reading").toHaveLength(2);
    for (const { program_name, university_name } of compared) {
      await button(`${comparison.add}: ${program_name}, ${university_name}`).click();
    }
    await page.getByRole("link", { name: new RegExp(`^${comparison.open.programs(2, 3).replace(/[()]/g, "\\$&").replace("3", "\\d")}$`) }).click();

    await expect(page).toHaveURL(/\/compare$/);
    const articles = page.getByRole("tabpanel").getByRole("article");
    await button(countedText[language].button).click();
    await expect(articles).toHaveCount(2);
    for (const [position, { program_name, facts }] of compared.entries()) {
      const article = articles.nth(position);
      await expect(article).toContainText(program_name);
      const valueOf = (key: string) =>
        article.locator("dl > div").filter({ has: page.locator("dt").getByText(comparison.facts[key], { exact: true }) }).locator("dd");
      const value = valueOf("application_deadlines");
      await value.scrollIntoViewIfNeeded();
      await expect(value).toBeVisible();
      await expect(value).toContainText(/\d/);
      await expect(value).not.toContainText(comparison.unknown);
      const source = value.getByRole("link");
      await expect(source).toBeVisible();
      await expect(source).toHaveAttribute("href", facts.application_deadlines.source_url!);
      await expect(valueOf("theory_practice")).toContainText(comparisonText[language].ourReading);
      await expect(valueOf("theory_practice").getByRole("link")).toHaveAttribute("href", facts.theory_practice.source_url!);
      await expect(article.getByText(real.check)).toBeVisible();
      await expect(article).not.toContainText(/undefined|null|NaN|\[object|[a-z]_[a-z]/);
    }
    await noOverflow(page);
    expect(problems).toEqual([]);
  });
}
