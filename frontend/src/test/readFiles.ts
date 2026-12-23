/** Read exported files the way a student's programs would. Used by vitest and Playwright. */
import { strFromU8, unzipSync } from "fflate";

export type Cell = string | number | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (xml: string) =>
  xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) : ENTITIES[name] ?? all);
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decode(match[1])).join("");
const attribute = (tag: string, name: string) => decode(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");
const columnIndex = (reference: string) =>
  [...reference.replace(/\d+/g, "")].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** Sheets in workbook order. Empty cells are null; a formula is an error. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  const files = unzipSync(new Uint8Array(bytes));
  const xml = (name: string) => (files[name] ? strFromU8(files[name]) : "");
  const shared = [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => texts(match[1]));
  const targets = new Map(
    [...xml("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g)].map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target")]),
  );
  return [...xml("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].map(([tag]) => {
    const content = xml(`xl/${targets.get(attribute(tag, "r:id"))}`);
    if (/<f[\s>/]/.test(content)) throw new Error("The sheet contains a formula");
    const rows = [...content.matchAll(/<row\s[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((row) => {
      const cells: Cell[] = [];
      for (const [, attributes, body = ""] of (row[1] ?? "").matchAll(/<c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attribute(attributes, "t");
        const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const index = columnIndex(attribute(attributes, "r"));
        while (cells.length < index) cells.push(null);
        cells[index] =
          type === "s" ? shared[Number(value)]
          : type === "inlineStr" ? texts(body)
          : value === undefined ? null
          : type === "" || type === "n" ? Number(value)
          : decode(value);
      }
      return cells;
    });
    return { name: attribute(tag, "name"), rows };
  });
}

export interface PdfPage {
  width: number;
  height: number;
  items: { text: string; x: number; y: number; width: number }[];
}

/** Text of each page with its position. pdf.js leaves out text that starts outside the page. */
export async function readPdf(bytes: Uint8Array): Promise<PdfPage[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const document = await task.promise;
  const pages: PdfPage[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const [left, bottom, right, top] = page.view;
    const { items } = await page.getTextContent();
    pages.push({
      width: right - left,
      height: top - bottom,
      items: items.flatMap((item) =>
        "str" in item ? [{ text: item.str, x: item.transform[4] - left, y: item.transform[5] - bottom, width: item.width }] : []),
    });
  }
  await task.destroy();
  return pages;
}

/** Without white space, so that line breaks do not matter. */
export const squash = (text: string) => text.normalize("NFC").replace(/\s+/g, "");
const pieces = (pages: PdfPage[]) => pages.flatMap(({ items }) => items.map(({ text }) => text));
export const pdfText = (pages: PdfPage[]) => squash(pieces(pages).join(""));
/** With one space between pieces, so that numbers next to each other stay apart. */
export const pdfWords = (pages: PdfPage[]) => pieces(pages).join(" ").normalize("NFC").replace(/\s+/g, " ");
export const count = (text: string, part: string) => text.split(part).length - 1;
