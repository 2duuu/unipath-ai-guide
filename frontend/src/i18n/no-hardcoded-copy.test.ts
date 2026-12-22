/**
 * Every user-visible string in components and pages must come from the
 * i18n dictionaries, otherwise it would not change when the visitor
 * switches language.
 *
 * The check parses each component with the TypeScript compiler and flags:
 * - JSX text containing words;
 * - placeholder / aria-label / alt / title attributes given as literals;
 * - string literals rendered as JSX children (e.g. {busy ? "Saving" : "Save"});
 * - literal titles and descriptions passed to toast(), and literal
 *   messages passed to alert() or setError().
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

const SRC = path.resolve(__dirname, "..");

// Not user-facing copy: brand fragments, contact details, placeholders.
const ALLOWED = new Set([
  "Uni", "Hub", "404", "contact@unihub.ro", "+40 721 234 567", "+40 7XX XXX XXX", "••••••••",
]);

const EXCLUDED = [
  path.join(SRC, "components", "ui"), // third-party shadcn primitives
  // Not rendered anywhere (no imports); flagged for removal separately.
  path.join(SRC, "components", "packages", "DownloadPDFButton.tsx"),
];

const VISIBLE_ATTRIBUTES = new Set(["placeholder", "aria-label", "alt", "title"]);
const MESSAGE_CALLS = new Set(["alert", "setError"]);

function listComponentFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (EXCLUDED.includes(full)) return [];
    if (entry.isDirectory()) return listComponentFiles(full);
    return entry.name.endsWith(".tsx") && !entry.name.includes(".test.") ? [full] : [];
  });
}

const hasWords = (text: string) => /[A-Za-z]{2,}/.test(text) && !ALLOWED.has(text.trim());

function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ");
  }
  return null;
}

/** String literals that end up as the value of an expression (through ?:, ||, ??, +). */
function renderedLiterals(node: ts.Expression): ts.Node[] {
  if (ts.isParenthesizedExpression(node)) return renderedLiterals(node.expression);
  if (ts.isConditionalExpression(node)) return [...renderedLiterals(node.whenTrue), ...renderedLiterals(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.PlusToken) {
      return [...renderedLiterals(node.left), ...renderedLiterals(node.right)];
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return renderedLiterals(node.right);
    return [];
  }
  return literalText(node) !== null ? [node] : [];
}

function hardcodedCopy(file: string): string[] {
  const code = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const report = (node: ts.Node, text: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    found.push(`${path.relative(SRC, file)}:${line + 1}: ${text.trim().replace(/\s+/g, " ")}`);
  };
  const reportLiterals = (expr: ts.Expression) => {
    for (const lit of renderedLiterals(expr)) {
      const text = literalText(lit)!;
      if (hasWords(text)) report(lit, text);
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && hasWords(node.text)) report(node, node.text);

    if (ts.isJsxAttribute(node) && VISIBLE_ATTRIBUTES.has(node.name.getText(source)) && node.initializer) {
      const init = node.initializer;
      if (ts.isStringLiteral(init) && hasWords(init.text)) report(init, init.text);
      if (ts.isJsxExpression(init) && init.expression) reportLiterals(init.expression);
    }

    // {expression} rendered as a child of an element.
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      reportLiterals(node.expression);
    }

    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (MESSAGE_CALLS.has(callee) && node.arguments[0]) reportLiterals(node.arguments[0]);
      if (callee === "toast" && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
        for (const prop of node.arguments[0].properties) {
          if (ts.isPropertyAssignment(prop) && ["title", "description"].includes(prop.name.getText(source))) {
            reportLiterals(prop.initializer);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("no hardcoded interface copy", () => {
  const files = listComponentFiles(SRC);

  it("finds the components and pages to check", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("takes every visible string in components and pages from the dictionaries", () => {
    expect(files.flatMap(hardcodedCopy)).toEqual([]);
  });
});
