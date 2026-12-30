/** Read exported files the way a student's programs would. Used by vitest and Playwright. */
import { strFromU8, unzipSync } from "fflate";

export type Cell = string | number | null;
/** What a cell looks like. Colours are #rrggbb. */
export interface CellStyle {
  /** null without a background. */
  fill: string | null;
  color: string;
  italic: boolean;
  bold: boolean;
  /** The line at the left edge, or null without one. */
  leftBorder: string | null;
  /** How a number is shown, such as "0%", or null for a standard format. */
  numberFormat: string | null;
}
/** Positions are in points from the top left of the sheet. */
export interface Picture {
  alt: string;
  type: "png" | "jpeg" | "gif" | "svg" | null;
  bytes: Uint8Array;
  /** 0 is the first row. */
  row: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Sheet {
  name: string;
  rows: Cell[][];
  /** For the same rows and columns as `rows`. */
  styles: CellStyle[][];
  frozen: { rows: number; columns: number };
  /** `titles` are the rows and columns repeated on every page, such as "$1:$2". */
  print: { paper: string; orientation: string; titles: string[] };
  pictures: Picture[];
  /** Where the text of a cell starts, from the left of the sheet, or null when it is centred or on the right. */
  textLeft: (row: number, column: number) => number | null;
  rowBottom: (row: number) => number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (xml: string) =>
  xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) : ENTITIES[name] ?? all);
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decode(match[1])).join("");
const attribute = (tag: string, name: string) => decode(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");
const columnIndex = (reference: string) =>
  [...reference.replace(/\d+/g, "")].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

const elements = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])[^>]*?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g"))].map(([tag, body = ""]) => ({ tag, body }));
const inside = (xml: string, name: string) => elements(xml, name)[0]?.body ?? "";
const POINTS_PER_PIXEL = 0.75;
const EMU_PER_POINT = 12_700;

/** The colour of an element, or `automatic` for the standard black text or an empty background. */
function colorOf(xml: string, name: string, automatic: string | null): string | null {
  const element = elements(xml, name)[0];
  if (!element) return automatic;
  const rgb = attribute(element.tag, "rgb");
  if (rgb) return `#${rgb.slice(-6).toLowerCase()}`;
  if (attribute(element.tag, "theme") === "1") return automatic; // the theme's text colour
  throw new Error(`Colour that the tests cannot read: ${element.tag}`);
}

function readStyles(xml: string): ((index: string) => CellStyle) {
  const fonts = elements(inside(xml, "fonts"), "font").map(({ body }) => ({
    color: colorOf(body, "color", "#000000")!, italic: /<i(\s*\/>|>|\s+val="(1|true)")/.test(body),
    bold: /<b(\s*\/>|>|\s+val="(1|true)")/.test(body),
  }));
  const fills = elements(inside(xml, "fills"), "fill").map(({ body }) =>
    (/patternType="solid"/.test(body) ? colorOf(body, "fgColor", null) : null));
  const borders = elements(inside(xml, "borders"), "border").map(({ body }) => {
    const left = elements(body, "left")[0];
    return left && attribute(left.tag, "style") ? colorOf(left.body, "color", "#000000") : null;
  });
  const numberFormats = new Map(elements(inside(xml, "numFmts"), "numFmt").map(({ tag }) => [attribute(tag, "numFmtId"), attribute(tag, "formatCode")]));
  const formats = elements(inside(xml, "cellXfs"), "xf").map(({ tag }) => ({
    ...(fonts[Number(attribute(tag, "fontId"))] ?? { color: "#000000", italic: false, bold: false }), fill: fills[Number(attribute(tag, "fillId"))] ?? null,
    leftBorder: borders[Number(attribute(tag, "borderId"))] ?? null, numberFormat: numberFormats.get(attribute(tag, "numFmtId")) ?? null,
  }));
  return (index) => formats[Number(index)] ?? { fill: null, color: "#000000", italic: false, bold: false, leftBorder: null, numberFormat: null };
}

function pictureType(bytes: Uint8Array | undefined): Picture["type"] {
  if (!bytes?.length) return null;
  const start = [...bytes.slice(0, 4)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (start === "89504e47") return "png";
  if (start.startsWith("ffd8ff")) return "jpeg";
  if (start === "47494638") return "gif";
  return /<svg[\s>]/.test(strFromU8(bytes)) ? "svg" : null;
}

/** Sheets in workbook order. Empty cells are null. A formula or anything outside the file is an error. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  const files = unzipSync(new Uint8Array(bytes));
  const xml = (name: string) => (files[name] ? strFromU8(files[name]) : "");
  /** Targets of the relationships of a file, by ID, as names in the workbook file. */
  const related = (file: string) => {
    const folder = file.slice(0, file.lastIndexOf("/"));
    const relations = elements(xml(`${folder}/_rels/${file.slice(folder.length + 1)}.rels`), "Relationship");
    return new Map(relations.map(({ tag }) => {
      const target = attribute(tag, "Target");
      if (attribute(tag, "TargetMode") === "External" || /^[a-z]+:/i.test(target)) throw new Error(`Link out of the file: ${target}`);
      return [attribute(tag, "Id"), new URL(target, `file:///${folder}/`).pathname.slice(1)];
    }));
  };
  const shared = [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => texts(match[1]));
  const styleOf = readStyles(xml("xl/styles.xml"));
  const formats = elements(inside(xml("xl/styles.xml"), "cellXfs"), "xf");
  const targets = related("xl/workbook.xml");
  return [...xml("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].map(([tag], position) => {
    const file = targets.get(attribute(tag, "r:id"))!;
    const content = xml(file);
    const relations = related(file);
    if (/<f[\s>/]/.test(content)) throw new Error("The sheet contains a formula");
    const indexes: string[][] = [];
    const rowElements = [...content.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)];
    const rows = rowElements.map(([, , inner = ""]) => {
      const cells: Cell[] = [];
      const own: string[] = [];
      for (const [, attributes, body = ""] of inner.matchAll(/<c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attribute(attributes, "t");
        const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const index = columnIndex(attribute(attributes, "r"));
        while (cells.length < index) cells.push(null);
        own[index] = attribute(attributes, "s");
        cells[index] =
          type === "s" ? shared[Number(value)]
          : type === "inlineStr" ? texts(body)
          : value === undefined ? null
          : type === "" || type === "n" ? Number(value)
          : decode(value);
      }
      indexes.push(cells.map((_, index) => own[index] ?? ""));
      return cells;
    });

    // Widths are in characters of 7 pixels, with 5 pixels around them.
    const widths = elements(content, "col").flatMap(({ tag: col }) => Array.from(
      { length: Math.min(Number(attribute(col, "max")), 100) - Number(attribute(col, "min")) + 1 },
      () => (Number(attribute(col, "width")) * 7 + 5) * POINTS_PER_PIXEL));
    const heights = rowElements.map(([, attributes = ""]) => Number(attribute(attributes, "ht")) || 15);
    const sum = (sizes: number[], length: number, standard: number) =>
      Array.from({ length }, (_, index) => sizes[index] ?? standard).reduce((total, size) => total + size, 0);
    const columnLeft = (column: number) => sum(widths, column, 48);
    const rowTop = (row: number) => sum(heights, row, 15);

    const drawings = elements(content, "drawing").map(({ tag: drawing }) => relations.get(attribute(drawing, "r:id"))!);
    const pictures = drawings.flatMap((drawing) => {
      const images = related(drawing);
      const anchors = ["oneCellAnchor", "twoCellAnchor"].flatMap((anchor) => elements(xml(drawing), anchor));
      return anchors.filter(({ body }) => elements(body, "pic").length).map(({ body }) => {
        const number = (part: string, name: string) => Number(inside(part, name) || 0);
        const position = (part: string) => ({
          x: columnLeft(number(part, "col")) + number(part, "colOff") / EMU_PER_POINT,
          y: rowTop(number(part, "row")) + number(part, "rowOff") / EMU_PER_POINT,
        });
        const from = inside(body, "from");
        const { x: left, y: top } = position(from);
        const size = elements(body, "ext").find(({ tag: ext }) => attribute(ext, "cx"))?.tag ?? "";
        const to = inside(body, "to");
        const end = to ? position(to)
          : { x: left + Number(attribute(size, "cx")) / EMU_PER_POINT, y: top + Number(attribute(size, "cy")) / EMU_PER_POINT };
        const image = images.get(attribute(elements(body, "blip")[0].tag, "r:embed"));
        return {
          alt: attribute(elements(body, "cNvPr")[0].tag, "descr"), type: pictureType(files[image ?? ""]), bytes: files[image ?? ""] ?? new Uint8Array(),
          row: number(from, "row"), left, top, right: end.x, bottom: end.y,
        };
      });
    });
    const setup = elements(content, "pageSetup")[0]?.tag ?? "";
    const titles = elements(xml("xl/workbook.xml"), "definedName").find(({ tag: name }) =>
      attribute(name, "name") === "_xlnm.Print_Titles" && attribute(name, "localSheetId") === String(position))?.body ?? "";
    const pane = elements(content, "pane").find(({ tag: pane }) => attribute(pane, "state") === "frozen")?.tag ?? "";
    return {
      name: attribute(tag, "name"),
      rows,
      styles: indexes.map((row) => row.map(styleOf)),
      frozen: { rows: Number(attribute(pane, "ySplit")), columns: Number(attribute(pane, "xSplit")) },
      print: {
        paper: attribute(setup, "paperSize"), orientation: attribute(setup, "orientation"),
        titles: titles ? decode(titles).split(",").map((area) => area.slice(area.lastIndexOf("!") + 1)).sort() : [],
      },
      pictures,
      textLeft: (row, column) => {
        const alignment = elements(formats[Number(indexes[row][column])]?.body ?? "", "alignment")[0]?.tag ?? "";
        if (/^(center|right)$/.test(attribute(alignment, "horizontal"))) return null;
        return columnLeft(column) + Number(attribute(alignment, "indent")) * 9 * POINTS_PER_PIXEL;
      },
      rowBottom: (row) => rowTop(row + 1),
    };
  });
}

/** Positions are in points from the bottom left; `y` of a text is its baseline. */
export interface PdfText {
  text: string;
  x: number;
  y: number;
  width: number;
  /** Font size in points. */
  size: number;
}
export interface PdfShape {
  left: number;
  bottom: number;
  right: number;
  top: number;
  /** Colours as #rrggbb, for what is filled and drawn. */
  fill: string | null;
  stroke: string | null;
}
export interface PdfPage {
  width: number;
  height: number;
  items: PdfText[];
  /** Filled and drawn paths. */
  shapes: PdfShape[];
  /** Every piece of text in the order it is written, with its colour as #rrggbb. */
  written: { text: string; color: string }[];
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The paths in the drawing instructions of a page, each with the box around it, and the coloured texts. */
function readDrawing({ fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>): Pick<PdfPage, "shapes" | "written"> {
  const fills = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
  const strokes = [OPS.stroke, OPS.closeStroke, ...fills.slice(2)];
  const shapes: PdfShape[] = [];
  const written: PdfPage["written"] = [];
  let state = { matrix: [1, 0, 0, 1, 0, 0] as Matrix, fill: "#000000", stroke: "#000000" };
  const saved: (typeof state)[] = [];
  fnArray.forEach((operator, index) => {
    const args = argsArray[index] as unknown[];
    if (operator === OPS.save) saved.push(state);
    else if (operator === OPS.restore) state = saved.pop() ?? state;
    else if (operator === OPS.transform) state = { ...state, matrix: multiply(state.matrix, args as unknown as Matrix) };
    else if (operator === OPS.setFillRGBColor) state = { ...state, fill: String(args[0]) };
    else if (operator === OPS.setStrokeRGBColor) state = { ...state, stroke: String(args[0]) };
    else if (operator === OPS.showText) {
      const text = (args[0] as (number | { unicode?: string })[]).map((glyph) => (typeof glyph === "object" ? glyph?.unicode ?? "" : "")).join("");
      written.push({ text: text.normalize("NFC"), color: state.fill });
    } else if (operator === OPS.constructPath && args[2]) {
      const [painted, , box] = args as [number, unknown, ArrayLike<number>];
      const fill = fills.includes(painted) ? state.fill : null;
      const stroke = strokes.includes(painted) ? state.stroke : null;
      if (!fill && !stroke) return;
      const corners = [[0, 1], [0, 3], [2, 1], [2, 3]].map(([x, y]) => multiply(state.matrix, [1, 0, 0, 1, box[x], box[y]]).slice(4));
      const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
      shapes.push({ left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys), fill, stroke });
    }
  });
  return { shapes, written };
}

/** Text and shapes of each page. pdf.js leaves out text that starts outside the page. */
export async function readPdf(bytes: Uint8Array): Promise<PdfPage[]> {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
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
        "str" in item ? [{
          text: item.str, x: item.transform[4] - left, y: item.transform[5] - bottom, width: item.width,
          size: Math.hypot(item.transform[2], item.transform[3]),
        }] : []),
      ...readDrawing(await page.getOperatorList(), OPS),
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
