/**
 * Which journeys run for which change (docs/ci.md). Run with: node --test .github/scripts/*.test.mjs
 * The cases use this repository's real files, so a move that breaks the selection fails here.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { JOURNEYS, SMOKE, selectJourneys, shardsFor } from "./select-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const all = readdirSync(path.join(root, "frontend/e2e")).filter((name) => name.endsWith(".spec.ts")).sort();

const runsAll = (...files) => assert.deepEqual(selectJourneys(files), all, files.join(", "));
const runsNone = (...files) => assert.deepEqual(selectJourneys(files), [], files.join(", "));
function runs(files, { including, without }) {
  const selected = selectJourneys(files);
  for (const file of [...files, ...including, ...without]) {
    assert.ok(existsSync(path.join(root, file.includes("/") ? file : `frontend/e2e/${file}`)), `${file} exists`);
  }
  for (const journey of [...including, ...SMOKE]) assert.ok(selected.includes(journey), `${files} runs ${journey}`);
  for (const journey of without) assert.ok(!selected.includes(journey), `${files} does not run ${journey}`);
}

test("a change to one area runs that area's journeys and the smoke journeys", () => {
  runs(["frontend/src/components/applications/Checklist.tsx"], {
    including: ["documents.spec.ts"], without: ["comparison.spec.ts", "quiz-v2.spec.ts", "saved.spec.ts"],
  });
  runs(["frontend/src/lib/comparison/pdf.ts"], {
    including: ["comparison.spec.ts"], without: ["documents.spec.ts", "reminders.spec.ts"],
  });
  runs(["backend/app/matching/refined_engine.py"], {
    including: ["comparison.spec.ts", "quiz.spec.ts"], without: ["documents.spec.ts", "navbar.spec.ts"],
  });
});

test("changes in two areas run the journeys of both", () => {
  const files = ["frontend/src/components/applications/Checklist.tsx", "frontend/src/lib/comparison/pdf.ts"];
  runs(files, { including: ["documents.spec.ts", "comparison.spec.ts"], without: [] });
});

test("code that every page or route needs runs everything", () => {
  runsAll("frontend/src/components/layout/Navbar.tsx");
  runsAll("frontend/src/i18n/ro.ts");
  runsAll("frontend/src/index.css");
  runsAll("frontend/src/App.tsx");
  runsAll("frontend/src/lib/routes.ts");
  runsAll("backend/app/main.py");
  runsAll("backend/app/db/database.py");
});

test("a changed journey runs itself, and one missing from the list always runs", (t) => {
  runs(["frontend/e2e/documents.spec.ts"], { including: ["documents.spec.ts"], without: ["comparison.spec.ts"] });
  const known = JOURNEYS["navbar.spec.ts"];
  t.after(() => { JOURNEYS["navbar.spec.ts"] = known; });
  delete JOURNEYS["navbar.spec.ts"];
  runs(["frontend/e2e/documents.spec.ts"], { including: ["navbar.spec.ts"], without: ["comparison.spec.ts"] });
});

test("whatever cannot be placed runs everything", () => {
  runsAll("frontend/package-lock.json");
  runsAll("frontend/playwright.config.ts");
  runsAll("frontend/tailwind.config.ts");
  runsAll("frontend/public/robots.txt");
  runsAll("backend/requirements.txt");
  runsAll("backend/data/catalog.db");
  runsAll("backend/data/real_programs.json");
  runsAll("backend/tests/data/test_catalog.db");
  runsAll(".github/workflows/ci.yml");
  runsAll(".github/scripts/select-e2e.mjs");
  runsAll("something-new.toml");
  // Deleted or renamed: the old name is not in the code any more.
  runsAll("frontend/src/components/quiz/Deleted.tsx");
  runsAll("frontend/src/test/deletedHelper.ts");
  runsAll("backend/app/quiz/deleted.py");
  // One such file is enough.
  runsAll("docs/ci.md", "frontend/src/components/applications/Checklist.tsx", "backend/requirements.txt");
});

test("documents and unit tests run no journeys, and do not hide code beside them", () => {
  runsNone();
  runsNone("");
  runsNone("docs/ci.md", "CLAUDE.md", "backend/README.md");
  runsNone("backend/tests/core/test_packages.py", "frontend/src/pages/Compare.test.tsx", "frontend/src/test/setup.ts");
  runs(["docs/ci.md", "backend/tests/core/test_packages.py", "frontend/src/lib/comparison/pdf.ts"], {
    including: ["comparison.spec.ts"], without: ["documents.spec.ts"],
  });
});

test("a unit test helper that a journey imports runs that journey", () => {
  runs(["frontend/src/test/documentsText.json"], { including: ["documents.spec.ts"], without: ["comparison.spec.ts"] });
});

test("the list names every journey, and only pages and routes that exist", () => {
  assert.deepEqual(Object.keys(JOURNEYS).sort(), all);
  for (const { pages, routes, seconds } of Object.values(JOURNEYS)) {
    for (const page of pages) assert.ok(existsSync(path.join(root, `frontend/src/pages/${page}.tsx`)), page);
    for (const route of routes) assert.ok(existsSync(path.join(root, `backend/app/api/routes/${route}.py`)), route);
    assert.ok(seconds > 0);
  }
});

test("each journey's list has the pages it opens by address", () => {
  const routes = read("frontend/src/lib/routes.ts");
  const app = read("frontend/src/App.tsx");
  const paths = new Map([...routes.matchAll(/^ {2}(\w+): "([^"]+)"/gm)].map(([, name, address]) => [address, name]));
  for (const [, from, name] of routes.matchAll(/from: "([^"]+)", to: ROUTES\.(\w+)/g)) paths.set(from, name);
  assert.ok(paths.size > 10);
  let checked = 0;
  for (const journey of all) {
    for (const [, address] of read(`frontend/e2e/${journey}`).matchAll(/\bgoto\("([^"?#]+)/g)) {
      const page = app.match(new RegExp(`ROUTES\\.${paths.get(address)}\\} element=\\{<(\\w+)`))?.[1];
      assert.ok(page, `${journey} opens ${address}, which is no page`);
      assert.ok(JOURNEYS[journey].pages.includes(page), `${journey} opens ${page}; add it to JOURNEYS`);
      checked++;
    }
  }
  assert.ok(checked > 20);
});

test("more journeys are split into more jobs, up to a limit", () => {
  assert.deepEqual(shardsFor([]), []);
  assert.deepEqual(shardsFor(["universities.spec.ts"]), ["1/1"]);
  const everything = shardsFor(all);
  assert.equal(everything.length, 8);
  assert.equal(everything[0], "1/8");
  assert.equal(everything.at(-1), "8/8");
  assert.ok(shardsFor(selectJourneys(["frontend/src/components/applications/Checklist.tsx"])).length < 8);
});

test("the workflow gets the choice as step outputs", () => {
  const script = path.join(root, ".github/scripts/select-e2e.mjs");
  const run = (input, ...args) => execFileSync(process.execPath, [script, ...args], {
    input, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "" },
  });
  assert.equal(run("docs/ci.md\n", "--github"), "e2e=false\ne2e_journeys=\ne2e_shards=[]\n");
  const everything = `e2e=true\ne2e_journeys=${all.join(" ")}\ne2e_shards=${JSON.stringify(shardsFor(all))}\n`;
  assert.equal(run("frontend/src/App.tsx\ndocs/ci.md\n", "--github"), everything);
  assert.equal(run("", "--all"), everything);
});
