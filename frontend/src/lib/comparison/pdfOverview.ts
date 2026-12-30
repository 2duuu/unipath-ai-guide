/**
 * The first page of the PDF: what is compared and how to read it.
 * Its text and spacing grow when there are fewer programs. Contract: "Files" in docs/contracts.md
 */
import type jsPDF from 'jspdf';
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { ACCENT, BOTTOM, FONT, INK, lineHeight, MARGIN, MUTED, NAVY, PAGE, TRACK, WARNING, WIDTH, type Writer } from './pdfWriter';
import { byUniversity, factText, isKnown, statusText } from './text';
import type { View } from './view';

const BRAND = '#2b8cee';
const RIGHT = PAGE.width - MARGIN;
/** The index and the rank are in a column at the right. */
const RESULT_WIDTH = 40;
const NAME_WIDTH = WIDTH - RESULT_WIDTH - 4;
/** The most programs that the results show, so the most on one overview page. */
const MAX_ON_PAGE = 12;
/** Font size of a program's name; the other sizes follow from it. */
const largestFor = (count: number) => [26, 24, 20][count - 1] ?? 18;
const SMALLEST = 8;
/** With few programs there is room for more than their names: points, and with fewer also facts. */
const MAX_WITH_POINTS = 3;
const MAX_WITH_FACTS = 2;
const KEY_FACTS = ['city', 'degree_level', 'duration_years', 'teaching_language'];
const COLUMN_GAP = 8;
const COLUMN = (WIDTH - COLUMN_GAP) / 2;

/** The logo from the page header (Navbar.tsx): a graduation cap on a rounded square, and the name. */
export function drawLogo(pdf: jsPDF, x: number, y: number, size: number) {
  pdf.setFillColor(BRAND);
  pdf.roundedRect(x, y, size, size, size * 0.3, size * 0.3, 'F');

  // Lucide's "graduation-cap" (ISC licence): 24 units wide, on a square of 40.
  const unit = size / 40;
  const at = (value: number) => (value + 8) * unit;
  pdf.setDrawColor('#ffffff');
  pdf.setLineWidth(2 * unit);
  pdf.setLineCap('round');
  pdf.setLineJoin('round');
  const curve = (points: number[][], fromX: number, fromY: number, closed = false) =>
    pdf.lines(points, x + at(fromX), y + at(fromY), [unit, unit], 'S', closed);
  curve([
    [0.78, -0.342, 0.77, -1.502, -0.019, -1.838], [-8.571, -3.904], [-0.53, -0.24, -1.13, -0.24, -1.66, 0],
    [-8.57, 3.9], [-0.8, 0.35, -0.8, 1.48, 0, 1.832], [8.57, 3.908], [0.53, 0.24, 1.13, 0.24, 1.66, 0],
  ], 21.42, 10.922, true);
  curve([[0, 6]], 22, 10);
  curve([[0, 3.5], [0, 1.657, 2.686, 3, 6, 3], [3.314, 0, 6, -1.343, 6, -3], [0, -3.5]], 6, 12.5);

  pdf.setFont(FONT, 'bold');
  pdf.setFontSize(size * 1.5);
  const baseline = y + size * 0.69;
  pdf.setTextColor(INK);
  pdf.text('Uni', x + size * 1.25, baseline);
  const width = pdf.getTextWidth('Uni');
  pdf.setTextColor(BRAND);
  pdf.text('Hub', x + size * 1.25 + width, baseline);
}

interface Block {
  title: string;
  lines: string[];
}

interface Entry {
  program: ComparisonProgram;
  /** Above the first program of each university on the page. */
  university: string[];
  /** Of the names, and of the names with the index and rank next to them. */
  namesHeight: number;
  headHeight: number;
  /** Strong points, weak points and facts, in two columns. */
  blocks: Block[];
}

const sizesFor = (name: number) => ({
  name,
  university: Math.max(8, name * 0.56),
  index: name * 1.35,
  rank: Math.max(8, name * 0.52),
  body: Math.min(10.5, Math.max(9, name * 0.52)),
});

const blockHeight = ({ lines }: Block, size: number) => (lines.length + 1) * lineHeight(size) + 1;
/** Of the rows of two blocks. */
const rowHeights = (blocks: Block[], size: number) =>
  Array.from({ length: Math.ceil(blocks.length / 2) }, (_, row) =>
    Math.max(...blocks.slice(row * 2, row * 2 + 2).map((block) => blockHeight(block, size))) + lineHeight(size) * 0.7);

type Details = 'facts' | 'points' | 'none';

function blocksOf(out: Writer, view: View, program: ComparisonProgram, count: number, details: Details, size: number): Block[] {
  if (details === 'none') return [];
  const copy = getCopy();
  const c = copy.comparison;
  const list = (title: string, items: string[]): Block =>
    ({ title, lines: items.flatMap((item) => out.lines(item, { size, width: COLUMN })) });
  const points = (title: string, texts: string[]) => list(title, texts.length ? texts.map((text) => `• ${text}`) : [c.none]);
  const facts = count === 1 ? view.facts : KEY_FACTS;
  const half = Math.ceil(facts.length / 2);
  const fact = (key: string) => {
    const value = program.facts[key];
    return `${c.facts[key]}: ${factText(copy, key, value)}${isKnown(value) ? ` (${statusText(copy, value)})` : ''}`;
  };
  return [
    // What fits and what does not. What is unknown is on the program's own page.
    ...view.lists(program).slice(0, 2).map(({ title, items }) => points(title, items)),
    ...(details === 'points' ? [] : [
      list(c.factsTitle, facts.slice(0, half).map(fact)), list('', facts.slice(half).map(fact)),
    ]),
  ];
}

/** The programs at the largest size that fits `space` mm, or null if none does. */
function fit(out: Writer, view: View, programs: ComparisonProgram[], space: number) {
  const count = programs.length;
  const readable = [20, 20, 18][count - 1] ?? 14;
  const possible: Details[] = [
    ...(count <= MAX_WITH_FACTS ? ['facts' as const] : []), ...(count <= MAX_WITH_POINTS ? ['points' as const] : []), 'none',
  ];
  // Names on one line if they can be large enough, then on two lines, then as they come. Large names come before details.
  const tries = [
    ...possible.flatMap((details) => [1, 2].map((maxLines) => ({ details, maxLines, smallest: readable }))),
    { details: 'none' as const, maxLines: Infinity, smallest: SMALLEST },
  ];
  for (const { details, maxLines, smallest } of tries) {
    for (let size = largestFor(count); size >= smallest; size -= 0.25) {
      const sizes = sizesFor(size);
      const entries = programs.map((program, position): Entry & { nameLines: number } => {
        const isFirst = programs[position - 1]?.university_id !== program.university_id;
        const university = isFirst
          ? out.lines(program.university_name, { size: sizes.university, width: NAME_WIDTH }) : [];
        const name = out.lines(program.program_name, { size, bold: true, width: NAME_WIDTH });
        const namesHeight = university.length * lineHeight(sizes.university) + name.length * lineHeight(size);
        return {
          program, university, namesHeight, nameLines: name.length,
          headHeight: Math.max(namesHeight, lineHeight(sizes.index) + lineHeight(sizes.rank)),
          blocks: blocksOf(out, view, program, count, details, sizes.body),
        };
      });
      if (entries.some(({ nameLines }) => nameLines > maxLines)) continue;
      // The same for every program, so that the distances between them are the same.
      const rows = entries.map(({ blocks }) => rowHeights(blocks, sizes.body));
      const blockRows = rows[0].map((_, row) => Math.max(...rows.map((heights) => heights[row])));
      const blocksHeight = blockRows.reduce((sum, height) => sum + height, 0);
      // Below the last program only its own lines count, so the space under it is not larger than between the others.
      const spare = blocksHeight - rows[count - 1].reduce((sum, height) => sum + height, 0);
      const height = entries.reduce((sum, entry) => sum + entry.headHeight + blocksHeight, 0) - spare;
      // At least a third of a line above and below each program.
      if (height + count * lineHeight(size) * 0.67 <= space) {
        return { sizes, entries, blockRows, lastRows: rows[count - 1], blocksHeight, gap: (space - height) / count };
      }
    }
  }
  return null;
}

function drawBlocks(out: Writer, blocks: Block[], blockRows: number[], size: number) {
  let top = out.y;
  blockRows.forEach((height, row) => {
    blocks.slice(row * 2, row * 2 + 2).forEach(({ title, lines }, column) => {
      const x = MARGIN + column * (COLUMN + COLUMN_GAP);
      out.y = top + lineHeight(size) * 0.7;
      if (title) out.text(title, { size, bold: true, color: ACCENT, x, width: COLUMN });
      else out.space(lineHeight(size));
      out.space(1);
      for (const line of lines) out.text(line, { size, x, width: COLUMN + 1 });
    });
    top += height;
  });
}

function drawEntries(out: Writer, fitted: NonNullable<ReturnType<typeof fit>>, view: View) {
  const { pdf } = out;
  const { sizes, entries, blockRows, lastRows, blocksHeight, gap } = fitted;
  entries.forEach(({ program, university, namesHeight, headHeight, blocks }, position) => {
    // Programs without a line between them are at the same university.
    if (position > 0 && university.length) {
      pdf.setDrawColor(TRACK);
      pdf.setLineWidth(0.3);
      pdf.line(MARGIN, out.y, RIGHT, out.y);
    }
    const top = out.y + gap / 2;
    // At the bottom, so a name is at the same height with and without a university above it.
    out.y = top + headHeight - namesHeight;
    if (university.length) out.text(program.university_name, { size: sizes.university, color: MUTED, width: NAME_WIDTH });
    out.text(program.program_name, { size: sizes.name, bold: true, width: NAME_WIDTH });

    const result = lineHeight(sizes.index) + lineHeight(sizes.rank);
    const put = (value: string, y: number) => pdf.text(value, RIGHT, y, { align: 'right' });
    const resultTop = top + (headHeight - result) / 2;
    pdf.setFont(FONT, 'bold');
    pdf.setFontSize(sizes.index);
    pdf.setTextColor(ACCENT);
    put(program.match_score === null ? '–' : view.index(program), resultTop + lineHeight(sizes.index) * 0.75);
    pdf.setFont(FONT, 'normal');
    pdf.setFontSize(sizes.rank);
    pdf.setTextColor(INK);
    put(view.place(program), resultTop + lineHeight(sizes.index) + lineHeight(sizes.rank) * 0.75);

    out.y = top + headHeight;
    drawBlocks(out, blocks, position === entries.length - 1 ? lastRows : blockRows, sizes.body);
    out.y = top + headHeight + blocksHeight + gap / 2;
  });
}

/** What the numbers at the right mean, on a dark bar like the header rows of the Excel file. */
function drawColumnTitles(out: Writer) {
  const { pdf } = out;
  const c = getCopy().comparison;
  const height = 12;
  pdf.setFillColor(NAVY);
  pdf.rect(MARGIN, out.y, WIDTH, height, 'F');
  pdf.setTextColor('#ffffff');
  pdf.setFont(FONT, 'bold');
  pdf.setFontSize(10);
  pdf.text(c.excel.program, MARGIN + 4, out.y + 7.2);
  pdf.setFontSize(9);
  pdf.text(c.scoreLabel, RIGHT - 4, out.y + 5.2, { align: 'right' });
  pdf.setFont(FONT, 'normal');
  pdf.text(c.rankLabel, RIGHT - 4, out.y + 9.4, { align: 'right' });
  out.space(height);
}

export function drawOverview(out: Writer, data: ComparisonExport, view: View) {
  const c = getCopy().comparison;
  drawLogo(out.pdf, MARGIN, MARGIN, 12);
  out.y = MARGIN + 12 + 7;
  out.text(c.pdf.title, { size: 20, bold: true });
  out.space(1);
  out.text(view.scoreMeaning, { size: 9.8 });
  out.text(c.notAdmission, { size: 9.8, bold: true });
  if (view.fileNotice) out.text(view.fileNotice, { size: 9.8, bold: true, color: WARNING });
  out.space(4);
  const listTop = out.y;

  // The notes on how to read the file, at the bottom.
  const note = { size: 8.5, color: MUTED };
  const notes = view.pdfNotes;
  const notesHeight = notes.reduce((sum, text) => sum + out.lines(text, note).length * lineHeight(note.size) + 1, 0);
  const notesTop = BOTTOM - notesHeight;
  out.y = notesTop;
  for (const text of notes) {
    out.text(text, note);
    out.space(1);
  }

  out.y = listTop;
  let end = notesTop - 4;
  let rest = byUniversity(data.programs);
  while (rest.length) {
    drawColumnTitles(out);
    let count = Math.min(rest.length, MAX_ON_PAGE);
    let fitted = fit(out, view, rest.slice(0, count), end - out.y);
    // One program always fits.
    while (!fitted && count > 1) fitted = fit(out, view, rest.slice(0, --count), end - out.y);
    if (fitted) drawEntries(out, fitted, view);
    rest = rest.slice(count);
    if (rest.length) {
      out.newPage();
      end = BOTTOM;
    }
  }
}
