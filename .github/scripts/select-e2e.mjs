/**
 * Chooses the end-to-end journeys (frontend/e2e/*.spec.ts) a change can affect, and how many
 * parallel jobs they are split into. See "Which journeys run" in docs/ci.md.
 *
 *   git diff --name-only HEAD^1 HEAD | node .github/scripts/select-e2e.mjs --github
 *   node .github/scripts/select-e2e.mjs --base origin/main     (locally: prints the journeys)
 *
 * A changed file selects the journeys whose pages or API routes import it, directly or not. A file
 * this script cannot place selects every journey. An import it cannot follow is an error, and then
 * the workflow runs everything. Every push to main runs all journeys, whatever changed.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const E2E = "frontend/e2e";

/**
 * The pages (frontend/src/pages) and API routes (backend/app/api/routes) that each journey tests, and
 * how long it takes on GitHub in both browsers together. The seconds only decide the number of jobs.
 * A journey that is missing here always runs.
 *
 * Not listed: a page that is only the target of a checked link, and what every signed-in page
 * requests for the header (applications, latest_results) in journeys that test neither. The journeys
 * that do test them are listed, and every push to main runs all of them.
 */
export const JOURNEYS = {
  "costs.spec.ts": { pages: ["Costs", "Contact"], routes: ["costs", "auth", "packages"], seconds: 50 },
  "applications.spec.ts": {
    pages: ["Applications", "Documents", "Faculties", "Contact", "PackageCheckout", "Login", "Signup", "Account"],
    routes: ["applications", "auth", "packages", "universities"],
    seconds: 43,
  },
  "comparison.spec.ts": {
    pages: ["Index", "Quiz", "Compare", "Faculties", "Login", "Signup", "Account", "Packages", "PackageCheckout"],
    routes: ["quiz", "latest_results", "exports", "auth", "packages", "universities"],
    seconds: 381,
  },
  "dialog.spec.ts": { pages: ["Faculties"], routes: ["auth", "packages", "universities"], seconds: 11 },
  "documents.spec.ts": { pages: ["Documents", "Applications"], routes: ["applications", "auth", "packages"], seconds: 50 },
  "letter.spec.ts": { pages: ["Training", "Documents"], routes: ["letters", "training", "applications", "auth", "packages"], seconds: 46 },
  // Measured locally, not on GitHub yet
  "look.spec.ts": { pages: ["Index", "HowItWorks", "Packages", "Faculties", "Contact"], routes: ["universities", "auth", "packages"], seconds: 60 },
  "navbar.spec.ts": { pages: ["Contact", "Account"], routes: ["applications", "auth", "packages"], seconds: 34 },
  "quiz-v2.spec.ts": {
    pages: ["Index", "Quiz", "Compare", "Account"],
    routes: ["quiz", "latest_results", "llm", "auth", "packages", "universities"],
    seconds: 170,
  },
  "quiz.spec.ts": { pages: ["Index", "Quiz"], routes: ["quiz"], seconds: 49 },
  // Measured locally, not on GitHub yet
  "real-catalog.spec.ts": { pages: ["Quiz", "Compare"], routes: ["quiz", "universities"], seconds: 50 },
  "recommendation.spec.ts": { pages: ["Training", "Documents"], routes: ["recommendations", "training", "applications", "auth", "packages"], seconds: 40 },
  "reminders.spec.ts": { pages: ["Applications", "Contact"], routes: ["applications", "auth", "packages"], seconds: 65 },
  "saved.spec.ts": {
    pages: ["Index", "Quiz", "Compare", "Account"],
    routes: ["quiz", "latest_results", "llm", "auth", "packages"],
    seconds: 90,
  },
  "services.spec.ts": {
    pages: ["Packages", "Contact"],
    routes: ["auth", "packages"],
    seconds: 105,
  },
  "training.spec.ts": { pages: ["Training", "Documents"], routes: ["training", "applications", "auth", "packages"], seconds: 130 },
  "universities.spec.ts": { pages: ["Faculties"], routes: ["universities"], seconds: 2 },
};

/** These run with every selection: the shortest check that the site, the API and the quiz work together. */
export const SMOKE = ["quiz.spec.ts", "universities.spec.ts"];

const SECONDS_PER_JOB = 110;
const MAX_JOBS = 8;
const SECONDS_IF_UNKNOWN = 60;

const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const isFile = (file) => existsSync(path.join(ROOT, file)) && statSync(path.join(ROOT, file)).isFile();

export const allJourneys = () => readdirSync(path.join(ROOT, E2E)).filter((name) => name.endsWith(".spec.ts")).sort();

/** The files of this repository that a TypeScript or CSS file imports. */
function frontendImports(file) {
  if (!/\.(tsx?|css)$/.test(file)) return [];
  const found = [];
  for (const [, imported] of read(file).matchAll(/(?:\bfrom|\bimport|\bimport\(|@import|\burl\()\s*["']([^"']+)["']/g)) {
    const name = imported.replace(/\?.*$/, ""); // Vite's "?inline" and the like
    const target = name.startsWith("@/") ? `frontend/src/${name.slice(2)}`
      : name.startsWith(".") ? path.posix.join(path.posix.dirname(file), name)
      : null;
    if (!target) continue; // a package
    const match = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => target + end).find(isFile);
    if (!match) throw new Error(`${file} imports ${name}, which was not found`);
    found.push(match);
  }
  return found;
}

/** The files of this repository that a Python file imports, also inside functions. */
function backendImports(file) {
  if (!file.endsWith(".py")) return [];
  const found = [];
  const add = (module) => {
    const target = `backend/${module.replaceAll(".", "/")}`;
    const match = [`${target}.py`, `${target}/__init__.py`].find(isFile);
    if (match) found.push(match);
    return Boolean(match);
  };
  const addWithPackages = (module) => {
    const parts = module.split(".");
    for (let end = 1; end < parts.length; end++) add(parts.slice(0, end).join("."));
    if (!add(module)) throw new Error(`${file} imports ${module}, which was not found`);
  };
  const code = read(file);
  if (/^\s*from\s+\./m.test(code)) throw new Error(`${file} has a relative import, which this script cannot follow`);
  for (const [, module, inBrackets, onLine] of code.matchAll(/^[ \t]*from\s+(app[\w.]*)\s+import\s+(?:\(([^)]*)\)|(.*))$/gm)) {
    addWithPackages(module);
    // An imported name can be a module itself.
    for (const name of (inBrackets ?? onLine).replace(/#.*$/gm, "").split(",")) {
      const [first] = name.trim().split(/\s+/);
      if (first) add(`${module}.${first}`);
    }
  }
  for (const [, module] of code.matchAll(/^[ \t]*import\s+(app[\w.]*)/gm)) addWithPackages(module);
  return found;
}

function reach(starts, importsOf, isExcluded = () => false) {
  const seen = new Set();
  const open = [...starts];
  while (open.length) {
    const file = open.pop();
    if (seen.has(file) || isExcluded(file)) continue;
    seen.add(file);
    open.push(...importsOf(file));
  }
  return seen;
}

const isPage = (file) => file.startsWith("frontend/src/pages/");
/**
 * The list of quizzes. The API's start and shared code import it, and through it every scoring engine,
 * but only journeys that take a quiz run them. The smoke journeys notice an engine that breaks the start.
 */
const QUIZ_LIST = "backend/app/quiz/versions.py";
const withoutEngines = (file) => (file === QUIZ_LIST ? [] : backendImports(file));
const isRoute = (file) => /^backend\/app\/api\/routes\/(?!__init__)/.test(file);

function buildGraph() {
  // What every page and every route needs: the shell around them.
  const everywhere = new Set([
    ...reach(["frontend/src/main.tsx"], frontendImports, isPage),
    ...reach(["backend/app/main.py"], withoutEngines, isRoute),
  ]);
  const uses = new Map(allJourneys().map((journey) => {
    const known = JOURNEYS[journey];
    if (!known) return [journey, null];
    return [journey, new Set([
      ...reach([`${E2E}/${journey}`, ...known.pages.map((page) => `frontend/src/pages/${page}.tsx`)], frontendImports),
      ...reach(known.routes.map((route) => `backend/app/api/routes/${route}.py`),
        known.routes.includes("quiz") ? backendImports : withoutEngines),
    ])];
  }));
  return { everywhere, uses };
}

/** Files that no journey runs, whatever they contain. Not the test catalog in backend/tests/data/, which most of them use. */
const isIrrelevant = (file) =>
  /^docs\/|\.md$|^backend\/tests\/(?!data\/)|^frontend\/src\/.*\.test\.tsx?$/.test(file);

/** The journeys to run for these changed files, sorted; empty if none can be affected. */
export function selectJourneys(files) {
  const all = allJourneys();
  const relevant = files.filter((file) => file && !isIrrelevant(file));
  if (!relevant.length) return [];
  const { everywhere, uses } = buildGraph();
  const selected = new Set();
  for (const file of relevant) {
    if (everywhere.has(file)) return all;
    const users = all.filter((journey) => uses.get(journey)?.has(file));
    if (users.length) users.forEach((journey) => selected.add(journey));
    // Helpers of the unit tests are the only other files known to be in no journey.
    else if (!(file.startsWith("frontend/src/test/") && isFile(file))) return all;
  }
  if (!selected.size) return [];
  return all.filter((journey) => selected.has(journey) || SMOKE.includes(journey) || !uses.get(journey));
}

/** One entry per parallel job, as Playwright's --shard expects them. */
export function shardsFor(journeys) {
  const seconds = journeys.reduce((sum, journey) => sum + (JOURNEYS[journey]?.seconds ?? SECONDS_IF_UNKNOWN), 0);
  const count = Math.min(MAX_JOBS, Math.ceil(seconds / SECONDS_PER_JOB));
  return Array.from({ length: count }, (_, index) => `${index + 1}/${count}`);
}

function main(args) {
  const git = (...rest) => execFileSync("git", rest, { cwd: ROOT, encoding: "utf8" });
  if (args[0] === "--base" && args[1]) {
    const committed = git("diff", "--name-only", "--no-renames", args[1] + "...HEAD");
    const local = git("diff", "--name-only", "--no-renames", "HEAD") + git("ls-files", "--others", "--exclude-standard");
    console.log(selectJourneys((committed + local).split("\n")).join("\n"));
  } else if (args[0] === "--github" || args[0] === "--all") {
    const journeys = args[0] === "--all" ? allJourneys() : selectJourneys(readFileSync(0, "utf8").split("\n"));
    const output = [
      `e2e=${journeys.length > 0}`,
      `e2e_journeys=${journeys.join(" ")}`,
      `e2e_shards=${JSON.stringify(shardsFor(journeys))}`,
    ].join("\n") + "\n";
    process.stdout.write(output);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  } else {
    console.error("Usage: select-e2e.mjs --base <ref> | --all | --github < changed-files");
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
