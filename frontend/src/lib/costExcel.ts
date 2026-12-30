/** An estimate as an Excel file, made in the browser. Contract: "The files" in docs/decisions/0036-cost-calculator.md */
import writeXlsxFile, { type CellObject, type Row } from 'write-excel-file/browser';
import type { Copy } from '@/i18n';
import { logoPicture, printing, spaced, titleRow } from '@/lib/comparison/excel';
import { COST_COLORS, ringOf } from '@/lib/costRing';
import { ringPicture } from '@/lib/ringPicture';
import { partText, shareText, typedAmount, type CostReport, type ReportTotal } from '@/lib/costReport';
import { totalText } from '@/lib/costText';
import type { Cost, Currency, Total } from '@/lib/costs';

/** The size of the picture. */
const RING = 400;
/** The currency before the number, in whole units or with cents. */
const formatOf = (currency: Currency, isExact = false) => `${currency === 'EUR' ? '[$€-x-euro2]' : `[$${currency}] `}#,##0${isExact ? '.00' : ''}`;
const border = { bottomBorderColor: '#DFE6F0', bottomBorderStyle: 'thin' } as const;
/** Text is always typed as text, so a name that starts with "=" is never a formula. */
const text = (value: string): CellObject => ({ value, type: String, wrap: true, align: 'left', alignVertical: 'center', indent: 1, ...border });
const quiet = (value: string): CellObject => ({ ...text(value), textColor: '#5F6675', fontStyle: 'italic' });
const number = (value: number, format: string): CellObject => ({ value, type: Number, format, align: 'right', alignVertical: 'center', ...border });
const bold = (cell: CellObject): CellObject => ({ ...cell, fontWeight: 'bold' });
const header = (value: string): CellObject => ({ ...bold(text(value)), textColor: '#FFFFFF', backgroundColor: '#1F3A5F' });

/** A number when it is known exactly, otherwise its text: a range, "≥" or that nothing is known. */
function totalCell(total: Total, copy: Copy, currency: Currency): CellObject {
  const isExact = total.complete && Math.round(total.low) === Math.round(total.high);
  return isExact ? number(total.low, formatOf(currency)) : { ...text(totalText(total, copy, currency)), align: 'right', indent: 0 };
}
function reportCell({ total, text: words, value }: ReportTotal, copy: Copy, currency: Currency): CellObject {
  if (value !== undefined) return number(value, formatOf(currency));
  return total ? totalCell(total, copy, currency) : { ...text(words), align: 'right', indent: 0 };
}
function partCell(cost: Cost, total: Total | null, copy: Copy, currency: Currency): CellObject {
  const isKnown = cost.state === 'amount' && total && total.low !== null;
  return isKnown && total.low === total.high ? number(total.low, formatOf(currency)) : { ...quiet(partText(cost, total, copy, currency)), align: 'right', indent: 0 };
}
function amountCell(cost: Cost, copy: Copy, currency: Currency): CellObject {
  if (cost.state !== 'amount') return quiet(typedAmount(cost, copy));
  if ((cost.currency === 'EUR' || cost.currency === currency) && cost.low === cost.high) return number(cost.low, formatOf(cost.currency, !Number.isInteger(cost.low)));
  return { ...text(typedAmount(cost, copy)), align: 'right', indent: 0 };
}

export function createCostExcel(report: CostReport): Promise<Blob> {
  const { copy, currency } = report;
  const { files: t, totals, split, fields } = copy.costs;
  const widths = [46, 30, 16];
  /** Long text goes over the whole width; its height follows from it. */
  const paragraph = (value: string, look: Partial<CellObject> = {}): Row => {
    const size = (look.fontSize ?? 11) / 11;
    const [cell] = spaced([{ ...text(value), ...look, bottomBorderStyle: undefined, bottomBorderColor: undefined } as CellObject], [92 / size], 6);
    return [{ ...cell, height: cell.height * size, columnSpan: 3 }, null, null];
  };
  const gap: Row = [null, null, null];
  const section = (...names: string[]): Row => [0, 1, 2].map((index) => header(names[index] ?? ''));
  const list = (title: string, lines: string[]): Row[] => (lines.length ? [gap, section(title), ...lines.map((line) => paragraph(line))] : []);

  const beforeSplit: Row[] = [
    // The title starts after the logo.
    [{ ...titleRow(report.title, 1, 0)[0] as CellObject, columnSpan: 3, align: 'left', indent: 19 }, null, null],
    section(t.sheets.overview),
    paragraph(report.name, { fontWeight: 'bold', fontSize: 14 }),
    ...report.facts.map((fact) => paragraph(fact)),
    ...(report.warning ? [paragraph(report.warning, { fontWeight: 'bold', textColor: '#6B3E00', backgroundColor: '#FFF5DD' })] : []),
    gap,
    section(t.totals),
    ...report.totals.map((total, index): Row => {
      const cells = spaced([text(total.name), reportCell(total, copy, currency)], widths, 6);
      return [...(index < 4 ? cells.map(bold) : cells), null];
    }),
    ...(report.scholarship ? [paragraph(report.scholarship)] : []),
    gap,
  ];
  const splitRow = beforeSplit.length + 1;
  const overview: Row[] = [
    ...beforeSplit,
    [header(split.title), ...[split.inYear, split.share].map((name): CellObject => ({ ...header(name), align: 'right', indent: 0 }))],
    ...report.split.map((group): Row => [
      { ...text(group.name), leftBorderColor: COST_COLORS[group.id], leftBorderStyle: 'thick' }, group.total.low === null ? { ...quiet('–'), align: 'right', indent: 0 } : totalCell(group.total, copy, currency),
      group.share === null || (group.share === 0 && group.total.high > 0) ? { ...quiet(shareText(group, copy)), align: 'right', indent: 0 } : number(group.share / 100, '0%'),
    ]),
    [bold(text(split.together)), bold(totalCell(report.together, copy, currency)), text('')],
    ...report.afterSplit.map((total): Row => [bold(text(total.name)), bold(reportCell(total, copy, currency)), text('')]),
    paragraph(`${split.withoutDeposit}${report.together.complete ? '' : ` ${split.onlyKnown}`}`),
    ...list(totals.missing, report.missing),
    ...list(totals.notConverted, report.notConverted ? [report.notConverted] : []),
    ...list(t.rates, report.rates),
    ...list(totals.how, report.how),
    gap,
    ...report.notes.map((note) => paragraph(note)),
  ];

  const slices = ringOf(report.split);
  const ring = slices.length ? [{
    content: ringPicture(slices, RING).buffer as ArrayBuffer, contentType: 'image/png' as const, width: RING, height: RING, dpi: 192, // half as large on screen
    anchor: { row: splitRow, column: 5 }, title: split.title,
    description: report.split.filter(({ share }) => share > 0).map((group) => `${group.name} ${shareText(group, copy)}`).join(', '),
  }] : [];

  const costWidths = [18, 40, 24, 16, 20, 20, 22, 36];
  const costs: Row[] = [
    titleRow(report.title, costWidths.length, 1),
    spaced([t.part, t.cost, fields.amount, fields.howOften, copy.costs.period.names.month, totals.start, split.inYear, t.note].map(header), costWidths),
    ...report.groups.flatMap((group) => group.costs.map(({ name, cost, month, start, year, notes }): Row => spaced([
      text(group.name), bold(text(name)), amountCell(cost, copy, currency), cost.state === 'amount' ? text(fields.frequencies[cost.frequency]) : text(''),
      partCell(cost, month, copy, currency), partCell(cost, start, copy, currency), partCell(cost, year, copy, currency), text(notes.join('\n')),
    ], costWidths, 6))),
  ];

  const look = { showGridLines: false, orientation: 'landscape' as const };
  return writeXlsxFile([
    { sheet: t.sheets.overview, data: overview, columns: [...widths, 3, 34].map((width) => ({ width })), ...look, orientation: undefined, // upright, so that the ring and the split fit on the first page
      images: [logoPicture(), ...ring] },
    { sheet: t.sheets.costs, data: costs, columns: costWidths.map((width) => ({ width })), stickyRowsCount: 2, ...look, images: [logoPicture()] },
  ], { fontFamily: 'Calibri', fontSize: 11, features: [printing([{}, {}], [t.sheets.overview, t.sheets.costs])] }).toBlob();
}
