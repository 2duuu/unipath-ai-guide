/**
 * The first page of the PDF: what is compared and how to read it.
 * Its text and spacing grow when there are fewer programs. Contract: "Files" in docs/contracts.md
 */
import type jsPDF from 'jspdf';
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { ACCENT, BOTTOM, FONT, INK, lineHeight, MARGIN, MUTED, PAGE, TRACK, WIDTH, type Writer } from './pdfWriter';
import { byUniversity } from './text';

const BRAND = '#2b8cee';
const RIGHT = PAGE.width - MARGIN;
/** The index and the rank are in a column at the right. */
const RESULT_WIDTH = 40;
const NAME_WIDTH = WIDTH - RESULT_WIDTH - 4;
/** The most programs that the results show, so the most on one overview page. */
const MAX_ON_PAGE = 12;
/** Font size of a program's name; the other sizes follow from it. */
const LARGEST = 28;
const SMALLEST = 8;

/** The logo from the page header (Navbar.tsx): a graduation cap on a rounded square, and the name. */
function drawLogo(pdf: jsPDF, x: number, y: number, size: number) {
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

interface Entry {
  program: ComparisonProgram;
  /** Above the first program of each university on the page. */
  university: string[];
  /** Of the names, and of the whole entry. */
  namesHeight: number;
  height: number;
}

const sizesFor = (name: number) => ({
  name,
  university: Math.max(8, name * 0.64),
  index: name * 1.15,
  rank: Math.max(8, name * 0.6),
});

/** The programs at the largest size that fits `space` mm, or null if none does. */
function fit(out: Writer, programs: ComparisonProgram[], space: number) {
  for (let size = LARGEST; size >= SMALLEST; size -= 0.25) {
    const sizes = sizesFor(size);
    const entries = programs.map((program, position): Entry => {
      const isFirst = programs[position - 1]?.university_id !== program.university_id;
      const university = isFirst
        ? out.lines(program.university_name, { size: sizes.university, bold: true, width: NAME_WIDTH }) : [];
      const name = out.lines(program.program_name, { size, bold: true, width: NAME_WIDTH });
      const namesHeight = university.length * lineHeight(sizes.university) + name.length * lineHeight(size);
      return { program, university, namesHeight, height: Math.max(namesHeight, lineHeight(sizes.index) + lineHeight(sizes.rank)) };
    });
    const height = entries.reduce((sum, entry) => sum + entry.height, 0);
    // At least a third of a line above and below each program.
    if (height + entries.length * lineHeight(size) * 0.67 <= space) {
      return { sizes, entries, gap: (space - height) / entries.length };
    }
  }
  return null;
}

function drawEntries(out: Writer, { sizes, entries, gap }: NonNullable<ReturnType<typeof fit>>, total: number) {
  const { pdf } = out;
  const c = getCopy().comparison;
  entries.forEach(({ program, university, namesHeight, height }, position) => {
    // Programs without a line between them are at the same university.
    if (position > 0 && university.length) {
      pdf.setDrawColor(TRACK);
      pdf.setLineWidth(0.3);
      pdf.line(MARGIN, out.y, RIGHT, out.y);
    }
    const top = out.y + gap / 2;
    // At the bottom, so a name is at the same height with and without a university above it.
    out.y = top + height - namesHeight;
    if (university.length) out.text(program.university_name, { size: sizes.university, bold: true, color: ACCENT, width: NAME_WIDTH });
    out.text(program.program_name, { size: sizes.name, bold: true, width: NAME_WIDTH });

    const result = lineHeight(sizes.index) + lineHeight(sizes.rank);
    const put = (value: string, y: number) => pdf.text(value, RIGHT, y, { align: 'right' });
    const resultTop = top + (height - result) / 2;
    pdf.setFont(FONT, 'bold');
    pdf.setFontSize(sizes.index);
    pdf.setTextColor(ACCENT);
    put(String(Math.round(program.match_score)), resultTop + lineHeight(sizes.index) * 0.75);
    pdf.setFont(FONT, 'normal');
    pdf.setFontSize(sizes.rank);
    pdf.setTextColor(INK);
    put(c.rank(program.rank, total), resultTop + lineHeight(sizes.index) + lineHeight(sizes.rank) * 0.75);
    out.y = top + height + gap / 2;
  });
}

/** What the numbers at the right mean. */
function drawColumnTitles(out: Writer) {
  const c = getCopy().comparison;
  out.pdf.setFont(FONT, 'normal');
  out.pdf.setFontSize(8.5);
  out.pdf.setTextColor(MUTED);
  for (const title of [c.scoreLabel, c.rankLabel]) {
    out.pdf.text(title, RIGHT, out.y + lineHeight(8.5) * 0.75, { align: 'right' });
    out.space(lineHeight(8.5));
  }
  out.space(1.5);
  out.pdf.setDrawColor(ACCENT);
  out.pdf.setLineWidth(0.5);
  out.pdf.line(MARGIN, out.y, RIGHT, out.y);
}

export function drawOverview(out: Writer, data: ComparisonExport) {
  const c = getCopy().comparison;
  drawLogo(out.pdf, MARGIN, MARGIN, 14);
  out.y = MARGIN + 14 + 7;
  out.text(c.pdf.title, { size: 22, bold: true });
  out.space(2);
  out.text(c.scoreMeaning, { size: 9.8 });
  out.text(c.notAdmission, { size: 9.8, bold: true });
  out.space(4);
  const listTop = out.y;

  // The notes on how to read the file, at the bottom.
  const note = { size: 8.5, color: MUTED };
  const notes = [c.about.unknown, c.about.unverified, c.about.points, c.rounded];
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
    let fitted = fit(out, rest.slice(0, count), end - out.y);
    // One program always fits.
    while (!fitted && count > 1) fitted = fit(out, rest.slice(0, --count), end - out.y);
    if (fitted) drawEntries(out, fitted, data.total);
    rest = rest.slice(count);
    if (rest.length) {
      out.newPage();
      end = BOTTOM;
    }
  }
}
