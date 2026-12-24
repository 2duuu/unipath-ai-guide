/** Desktop Excel reports a damaged file when a sheet does not follow the spreadsheet schema (CT_Worksheet, ECMA-376). */
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { setLanguage } from "@/i18n";
import { LANGUAGES, exportOf } from "@/test/comparisonFixtures";

/** Every element that <worksheet> may contain, in the order that the schema requires. */
const ORDER = [
  "sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr", "sheetProtection",
  "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate", "customSheetViews", "mergeCells",
  "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions", "pageMargins", "pageSetup",
  "headerFooter", "rowBreaks", "colBreaks", "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing",
  "legacyDrawing", "legacyDrawingHF", "drawingHF", "picture", "oleObjects", "controls", "webPublishItems",
  "tableParts", "extLst",
];
const REPEATABLE = ["cols", "conditionalFormatting"];

describe.each(LANGUAGES)("Excel file structure in %s", (language) => {
  it("has only known elements in each sheet, in schema order and not repeated", async () => {
    setLanguage(language);
    const { createExcelBlob } = await import("./excel");
    const blob = await createExcelBlob(exportOf("xlsx"));
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const sheets = Object.keys(files).filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name)).sort();
    expect(sheets).toHaveLength(3);

    const problems = sheets.flatMap((name) => {
      const root = new DOMParser().parseFromString(strFromU8(files[name]), "application/xml").documentElement;
      expect(root.localName, `${name} is a well-formed worksheet`).toBe("worksheet");
      const children = [...root.children].map(({ localName }) => localName);
      expect(children, name).toContain("sheetData");
      return children.flatMap((child, index) => {
        if (!ORDER.includes(child)) return [`${name}: unknown <${child}>`];
        if (children.indexOf(child) < index && !REPEATABLE.includes(child)) return [`${name}: repeated <${child}>`];
        const previous = children[index - 1];
        return index > 0 && ORDER.indexOf(previous) > ORDER.indexOf(child)
          ? [`${name}: <${child}> after <${previous}>`] : [];
      });
    });
    expect(problems).toEqual([]);
  });
});
