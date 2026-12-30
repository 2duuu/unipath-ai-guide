/** An estimate as a PDF, made in the browser. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import { drawLogo } from '@/lib/comparison/pdfOverview';
import { ACCENT, BOTTOM, createDocument, FONT, INK, lineHeight, MARGIN, MUTED, NAVY, PAGE, TRACK, WARNING, WIDTH, Writer } from '@/lib/comparison/pdfWriter';
import { partText, shareText, typedAmount, type CostReport } from '@/lib/costReport';
import { totalText } from '@/lib/costText';
import { printable } from '@/lib/cv';

const SIZE = 9;
const RIGHT = PAGE.width - MARGIN;
/** Cost, amount, and the three parts at the right. */
const COLUMNS = [54, 42, 26, 26, 26];
interface Cell {
  text: string;
  isBold?: boolean;
  color?: string;
}

export function createCostPdf(report: CostReport): Blob {
  const { copy } = report;
  const { files: t, totals, split } = copy.costs;
  const pdf = createDocument(report.title);
  pdf.setLanguage(report.language === 'ro' ? 'ro' : 'en-GB');
  const out = new Writer(pdf);
  const line = (y: number, color = TRACK) => {
    pdf.setDrawColor(color);
    pdf.setLineWidth(0.2);
    pdf.line(MARGIN, y, RIGHT, y);
  };
  /** Cells side by side, on one page. The first two start at the left, the others end at the right. */
  const row = (cells: Cell[], { background }: { background?: string } = {}) => {
    const styled = cells.map(({ text, isBold, color }, index) => ({
      index, isBold, color, lines: out.lines(printable(text), { size: SIZE, bold: isBold, width: COLUMNS[index] - 3 }),
    }));
    const height = Math.max(...styled.map(({ lines }) => lines.length)) * lineHeight(SIZE) + 2.2;
    out.ensure(height);
    if (background) {
      pdf.setFillColor(background);
      pdf.rect(MARGIN, out.y, WIDTH, height, 'F');
    }
    for (const { index, isBold, color, lines } of styled) {
      const start = MARGIN + COLUMNS.slice(0, index).reduce((sum, width) => sum + width, 0);
      pdf.setFont(FONT, isBold ? 'bold' : 'normal');
      pdf.setFontSize(SIZE);
      pdf.setTextColor(color ?? INK);
      lines.forEach((text, place) => pdf.text(
        text, index < 2 ? start + 1.5 : start + COLUMNS[index] - 1.5, out.y + 1.1 + lineHeight(SIZE) * (place + 0.75), { align: index < 2 ? 'left' : 'right' },
      ));
    }
    out.y += height;
  };

  drawLogo(pdf, MARGIN, out.y, 9);
  out.space(14);
  out.text(report.title, { size: 20, bold: true });
  out.space(1);
  out.text(printable(report.name), { size: 13, bold: true, color: ACCENT });
  out.text(report.facts.join('  |  '), { color: MUTED });
  if (report.warning) {
    out.space(1.5);
    out.text(report.warning, { bold: true, color: WARNING });
  }

  out.heading(t.totals);
  for (const [index, [name, total]] of report.totals.entries()) {
    out.row(name, totalText(total, copy), 105, { bold: true, size: index < 3 ? 11.5 : 9.5 });
    line(out.y);
    out.space(1);
  }

  const barStart = MARGIN + 108;
  const barWidth = 42;
  out.space(3);
  out.ensure(20 + report.split.length * 8);
  out.text(split.title, { size: 12, bold: true, color: ACCENT });
  out.space(1);
  const hasSplit = report.split.some(({ total }) => total.low !== null);
  if (!hasSplit) out.text(split.empty);
  else {
    const height = lineHeight(SIZE);
    for (const group of report.split) {
      const top = out.y;
      out.text(group.name, { size: SIZE, bold: true, width: 38 });
      out.y = top;
      if (group.total.low !== null) out.text(totalText(group.total, copy), { size: SIZE, x: MARGIN + 42, width: 62 });
      out.y = top;
      pdf.setFillColor(TRACK);
      pdf.rect(barStart, top + 0.4, barWidth, 3.6, 'F');
      if (group.share) {
        pdf.setFillColor(ACCENT);
        pdf.rect(barStart, top + 0.4, (barWidth * group.share) / 100, 3.6, 'F');
      }
      out.text(shareText(group, copy), { size: SIZE, x: barStart + barWidth + 2, width: WIDTH - 108 - barWidth - 2 });
      out.y = Math.max(out.y, top + height) + 2.2;
    }
    out.row(split.together, totalText(report.together, copy), 42, { bold: true });
    out.text(`${split.withoutDeposit}${report.together.complete ? '' : ` ${split.onlyKnown}`}`, { size: 8.5, color: MUTED });
  }

  out.space(3);
  out.ensure(40);
  out.text(t.costs, { size: 12, bold: true, color: ACCENT });
  out.space(1);
  const header = () => row(
    [t.cost, copy.costs.fields.amount, totals.month, totals.start, split.inYear].map((text) => ({ text, isBold: true, color: '#ffffff' })), { background: NAVY },
  );
  header();
  for (const group of report.groups) {
    if (out.y + 18 > BOTTOM) {
      out.newPage();
      header();
    }
    row([{ text: group.name, isBold: true, color: NAVY }], { background: '#edf3fa' });
    for (const { name, cost, month, start, year, notes } of group.costs) {
      const isKnown = cost.state === 'amount';
      row([
        { text: name, isBold: isKnown },
        {
          text: [isKnown ? `${typedAmount(cost, copy)} ${copy.costs.fields.frequencies[cost.frequency]}` : typedAmount(cost, copy), ...notes].join('\n'),
          color: isKnown ? INK : MUTED,
        },
        ...[month, start, year].map((total) => ({ text: partText(cost, total, copy) })),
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
