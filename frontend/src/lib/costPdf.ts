/** An estimate as a PDF, made in the browser. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import type jsPDF from 'jspdf';
import { drawLogo } from '@/lib/comparison/pdfOverview';
import { BOTTOM, createDocument, FONT, INK, lineHeight, MARGIN, MUTED, PAGE, TRACK, WARNING, WIDTH, Writer } from '@/lib/comparison/pdfWriter';
import { COST_COLORS, drawnSlice, ringOf, type Slice } from '@/lib/costRing';
import { partText, shareText, typedAmount, type CostReport } from '@/lib/costReport';
import { totalText } from '@/lib/costText';
import { printable } from '@/lib/cv';

/** The blue of the page, and its light one. */
const BLUE = '#1466b8';
const PALE = '#e8f2fd';
const SIZE = 9;
const RIGHT = PAGE.width - MARGIN;
/** Cost, amount, and the three parts at the right. */
const COLUMNS = [54, 42, 26, 26, 26];
/** The radius of the ring in mm. */
const RING = 25;

/** Each slice is one filled shape: along the outside, and back along the inside. */
function drawRing(pdf: jsPDF, slices: Slice[], x: number, y: number) {
  for (const slice of slices) {
    const { start, end } = drawnSlice(slice, 0.007);
    const steps = Math.max(2, Math.ceil((end - start) * 180));
    const arc = (radius: number) => Array.from({ length: steps + 1 }, (_, step) => {
      const angle = 2 * Math.PI * (start + ((end - start) * step) / steps);
      return [x + radius * Math.sin(angle), y - radius * Math.cos(angle)];
    });
    const points = [...arc(RING), ...arc(RING * 0.66).reverse()];
    pdf.setFillColor(COST_COLORS[slice.id]);
    pdf.lines(points.slice(1).map(([a, b], index) => [a - points[index][0], b - points[index][1]]), points[0][0], points[0][1], [1, 1], 'F', true);
  }
}

interface Cell {
  text: string;
  isBold?: boolean;
  color?: string;
}

export function createCostPdf(report: CostReport): Blob {
  const { copy, currency } = report;
  const { files: t, totals, split } = copy.costs;
  const pdf = createDocument(report.title);
  pdf.setLanguage(report.language === 'ro' ? 'ro' : 'en-GB');
  const out = new Writer(pdf);
  const line = (y: number, start = MARGIN) => {
    pdf.setDrawColor(TRACK);
    pdf.setLineWidth(0.2);
    pdf.line(start, y, RIGHT, y);
  };
  /** This size, or a smaller one with which no word, and so no amount, is broken. */
  const fitting = (value: string, size: number, isBold: boolean, width: number) => {
    pdf.setFont(FONT, isBold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const longest = Math.max(...value.split(/[ \n]/).map((word) => pdf.getTextWidth(word)));
    return longest > width ? Math.floor((size * width * 10) / longest) / 10 : size;
  };
  /** Cells side by side, on one page. The first two start at the left, the others end at the right. */
  const row = (cells: Cell[], { background }: { background?: string } = {}) => {
    const styled = cells.map(({ text, isBold, color }, index) => {
      const width = COLUMNS[index] - 3;
      const size = index ? fitting(printable(text), SIZE, isBold, width) : SIZE; // a long name can be broken
      return { index, isBold, color, size, lines: out.lines(printable(text), { size, bold: isBold, width }) };
    });
    const height = Math.max(...styled.map(({ lines }) => lines.length)) * lineHeight(SIZE) + 2.2;
    out.ensure(height);
    if (background) {
      pdf.setFillColor(background);
      pdf.rect(MARGIN, out.y, WIDTH, height, 'F');
    }
    for (const { index, isBold, color, size, lines } of styled) {
      const start = MARGIN + COLUMNS.slice(0, index).reduce((sum, width) => sum + width, 0);
      pdf.setFont(FONT, isBold ? 'bold' : 'normal');
      pdf.setFontSize(size);
      pdf.setTextColor(color ?? INK);
      lines.forEach((text, place) => pdf.text(
        text, index < 2 ? start + 1.5 : start + COLUMNS[index] - 1.5, out.y + 1.1 + lineHeight(SIZE) * (place + 0.75), { align: index < 2 ? 'left' : 'right' },
      ));
    }
    out.y += height;
  };

  drawLogo(pdf, MARGIN, out.y, 9);
  out.space(15);
  out.text(report.title, { size: 22, bold: true });
  out.space(1);
  out.text(printable(report.name), { size: 13, bold: true, color: BLUE });
  out.text(report.facts.join('  |  '), { color: MUTED });
  if (report.warning) {
    out.space(1.5);
    out.text(report.warning, { bold: true, color: WARNING });
  }

  // The four periods, side by side on light blue.
  out.heading(t.totals);
  const quarter = (WIDTH - 10) / 4;
  const main = report.totals.slice(0, 4).map(({ name, text }, index) => ({ name, value: text, x: MARGIN + 5 + index * quarter }));
  const large = Math.min(...main.map(({ value }) => fitting(value, 14, true, quarter - 3)));
  const linesOf = (value: string, size: number, bold: boolean) => out.lines(value, { size, bold, width: quarter - 3 });
  const nameHeight = Math.max(...main.map(({ name }) => linesOf(name, SIZE, false).length)) * lineHeight(SIZE);
  const bandHeight = 11 + nameHeight + Math.max(...main.map(({ value }) => linesOf(value, large, true).length)) * lineHeight(large);
  out.ensure(bandHeight);
  const bandTop = out.y;
  pdf.setFillColor(PALE);
  pdf.roundedRect(MARGIN, bandTop, WIDTH, bandHeight, 3, 3, 'F');
  main.forEach(({ name, value, x }, index) => {
    out.y = bandTop + 5;
    out.text(name, { size: SIZE, color: MUTED, x, width: quarter - 3 });
    out.y = bandTop + 6 + nameHeight;
    out.text(value, { size: large, bold: true, color: index ? INK : BLUE, x, width: quarter - 3 });
  });
  out.y = bandTop + bandHeight + 3;
  for (const { name, text } of report.totals.slice(4)) {
    out.row(name, text, 105, { bold: true });
    line(out.y);
    out.space(1);
  }
  if (report.scholarship) out.text(report.scholarship, { size: 8.5, color: MUTED });

  out.space(3);
  out.ensure(68);
  out.text(split.title, { size: 12, bold: true, color: BLUE });
  out.space(2);
  const slices = ringOf(report.split);
  if (report.split.every(({ total }) => total.low === null)) out.text(split.empty);
  else {
    const start = slices.length ? MARGIN + RING * 2 + 10 : MARGIN;
    const [amountStart, barStart] = [start + 30, start + 66];
    const barWidth = RIGHT - 21 - barStart;
    const top = out.y;
    if (slices.length) {
      const middle = { x: MARGIN + RING, y: top + RING };
      drawRing(pdf, slices, middle.x, middle.y);
      const width = RING * 1.1;
      const together = totalText(report.together, copy, currency);
      const texts = [{ text: split.inYear, size: 7.5, color: MUTED }, { text: together, size: fitting(together, 11, true, width), bold: true }]
        .map((each) => ({ ...each, lines: out.lines(each.text, { ...each, width }) }));
      let y = middle.y - texts.reduce((sum, { lines, size }) => sum + lines.length * lineHeight(size), 0) / 2;
      for (const { lines, size, bold, color } of texts) {
        pdf.setFont(FONT, bold ? 'bold' : 'normal');
        pdf.setFontSize(size);
        pdf.setTextColor(color ?? INK);
        for (const each of lines) {
          pdf.text(each, middle.x, y + lineHeight(size) * 0.75, { align: 'center' });
          y += lineHeight(size);
        }
      }
    }
    out.y = top + 3;
    for (const group of report.split) {
      const rowTop = out.y;
      out.text(group.name, { size: SIZE, bold: true, x: start, width: 28 });
      let end = out.y;
      out.y = rowTop;
      if (group.total.low !== null) {
        const amount = totalText(group.total, copy, currency);
        out.text(amount, { size: fitting(amount, SIZE, false, 34), x: amountStart, width: 34 });
      }
      end = Math.max(end, out.y);
      out.y = rowTop;
      pdf.setFillColor(TRACK);
      pdf.rect(barStart, rowTop + 0.4, barWidth, 3.6, 'F');
      if (group.share) {
        pdf.setFillColor(COST_COLORS[group.id]);
        pdf.rect(barStart, rowTop + 0.4, (barWidth * group.share) / 100, 3.6, 'F');
      }
      out.text(shareText(group, copy), { size: SIZE, x: barStart + barWidth + 2, width: 19 });
      out.y = Math.max(end, out.y) + 3;
    }
    line(out.y - 1, start);
    const rowTop = out.y + 1;
    out.y = rowTop;
    out.text(split.together, { size: SIZE, bold: true, x: start, width: 28 });
    out.y = rowTop;
    out.text(totalText(report.together, copy, currency), { size: SIZE, bold: true, x: amountStart, width: RIGHT - amountStart });
    for (const { name, text } of report.afterSplit) {
      out.space(1.5);
      const lineTop = out.y;
      out.text(name, { size: SIZE, bold: true, x: start, width: 28 });
      const end = out.y;
      out.y = lineTop;
      out.text(text, { size: SIZE, bold: true, x: amountStart, width: RIGHT - amountStart });
      out.y = Math.max(out.y, end);
    }
    out.y = Math.max(out.y + 2, slices.length ? top + RING * 2 + 3 : 0);
    out.text(`${split.withoutDeposit}${report.together.complete ? '' : ` ${split.onlyKnown}`}`, { size: 8.5, color: MUTED });
  }

  out.space(3);
  out.ensure(40);
  out.text(t.costs, { size: 12, bold: true, color: BLUE });
  out.space(1);
  const header = () => row(
    [t.cost, copy.costs.fields.amount, copy.costs.period.names.month, totals.start, split.inYear].map((text) => ({ text, isBold: true, color: '#ffffff' })), { background: BLUE },
  );
  header();
  for (const group of report.groups) {
    if (out.y + 18 > BOTTOM) {
      out.newPage();
      header();
    }
    row([{ text: group.name, isBold: true, color: BLUE }], { background: PALE });
    for (const { name, cost, month, start, year, notes } of group.costs) {
      const isKnown = cost.state === 'amount';
      row([
        { text: name, isBold: isKnown },
        {
          text: [isKnown ? `${typedAmount(cost, copy)} ${copy.costs.fields.frequencies[cost.frequency]}` : typedAmount(cost, copy), ...notes].join('\n'),
          color: isKnown ? INK : MUTED,
        },
        ...[month, start, year].map((total) => ({ text: partText(cost, total, copy, currency) })),
      ]);
      line(out.y);
    }
  }

  const list = (title: string, lines: string[]) => {
    if (!lines.length) return;
    out.heading(title);
    for (const each of lines) out.text(`• ${printable(each)}`, { size: SIZE });
  };
  list(totals.missing, report.missing);
  list(totals.notConverted, report.notConverted ? [report.notConverted] : []);
  list(t.rates, report.rates);
  list(totals.how, report.how);
  out.space(3);
  for (const note of report.notes) out.text(note, { size: SIZE, color: MUTED });

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont(FONT, 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(MUTED);
    pdf.text(`${page} / ${pages}`, RIGHT, PAGE.height - 10, { align: 'right' });
  }
  return pdf.output('blob');
}
