/** All matched programs as an Excel file, in the current interface language. */
import writeXlsxFile, { type CellObject, type Feature, type Row } from 'write-excel-file/browser';
import logo from '@/assets/unihub-logo.png?inline';
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { byUniversity, factText, isKnown, statusText } from './text';
import { comparisonView } from './view';

/** In every version of Excel, and close to the website's font. */
const FONT = { fontFamily: 'Calibri', fontSize: 11 };
const ROW_LINE = 15;
const ROW_PADDING = 12;
const LINE = '#DFE6F0';
const GOLD = '#FFEDB3';
const border = { bottomBorderColor: LINE, bottomBorderStyle: 'thin' } as const;

/** Text is always typed as text, so a value that starts with "=" is never a formula. */
const text = (value: string): CellObject => ({ value, type: String, wrap: true, align: 'left', alignVertical: 'center', indent: 1, ...border });
const number = (value: number, format: string): CellObject => ({ value, type: Number, format, align: 'center', alignVertical: 'center', ...border });
/** "Unknown", "Not scored" and "None". */
const missing = (value: string): CellObject => ({ ...text(value), textColor: '#5F6675', fontStyle: 'italic' });

const header = (value: string, isScore = false): CellObject => ({
  ...text(value), fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: isScore ? '#1D5FA8' : '#1F3A5F',
  // Above centred numbers.
  ...(isScore ? { align: 'center', indent: 0 } : {}),
});

/** Every second program has a light background. */
const striped = (row: CellObject[], position: number): Row =>
  position % 2 ? row.map((cell) => ({ backgroundColor: '#F3F7FC', ...cell })) : row;

/** How many lines a text takes in a column. A little more than needed, so nothing is cut off. */
function lineCount(value: CellObject['value'], width: number): number {
  const room = Math.max(4, width - 2.5);
  return String(value ?? '').split('\n').reduce((lines, line) => {
    let used = 0;
    let count = 1;
    for (const word of line.split(' ')) {
      if (used && used + word.length > room) {
        count += 1;
        used = 0;
      }
      count += Math.max(0, Math.ceil(word.length / room) - 1);
      used += word.length + 1;
    }
    return lines + count;
  }, 0);
}

/** Excel has no space around text, so the row is higher than its text. */
export const spaced = (row: CellObject[], widths: number[], padding = ROW_PADDING): CellObject[] => {
  const lines = Math.max(...row.map(({ value }, index) => lineCount(value, widths[index])));
  return row.map((cell) => ({ ...cell, height: lines * ROW_LINE + padding }));
};

interface PrintSetup {
  /** Repeated at the left of every page. */
  columns?: string;
  /** A new page starts after these columns. Without them a sheet is one page wide. */
  breaks?: number[];
  scale?: number;
}

/** Landscape A4 with the title and header on every page, which the library has no option for. */
export function printing(setups: PrintSetup[], names: string[]): Feature<File | Blob | ArrayBuffer> {
  const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform: (content, _, { sheetIndex }) => {
            const { breaks, scale } = setups[sheetIndex];
            const size = breaks ? `scale="${scale}"` : 'fitToWidth="1" fitToHeight="0"';
            const margins = '<pageMargins left="0.4" right="0.4" top="0.4" bottom="0.5" header="0.2" footer="0.25"/>';
            const setup = `${margins}<pageSetup paperSize="9" orientation="landscape" ${size}/><headerFooter><oddFooter>&amp;R&amp;P / &amp;N</oddFooter></headerFooter>`
              + (breaks ? `<colBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.map((id) => `<brk id="${id}" max="1048575" man="1"/>`).join('')}</colBreaks>` : '');
            return content
              // The library writes its own margins for a landscape sheet, and Excel rejects a file that has them twice.
              .replace(/<pageMargins[^>]*\/>/, '')
              .replace(/<pageSetup[^>]*\/>/, setup)
              .replace(/(<worksheet[^>]*>)/, breaks ? '$1' : '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
          },
        },
        'xl/workbook.xml': {
          transform: (content) => {
            const titles = names.map((name, index) => {
              const sheet = `'${xml(name.replace(/'/g, "''"))}'!`;
              const { columns } = setups[index];
              return `<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${columns ? `${sheet}${columns},` : ''}${sheet}$1:$2</definedName>`;
            }).join('');
            return content.replace(/<definedNames\s*\/>|<definedNames>\s*<\/definedNames>/, `<definedNames>${titles}</definedNames>`);
          },
        },
      },
    },
  };
}

/** The row with the logo and the title, above the header of each sheet. */
const TITLE_HEIGHT = 48;
/** So that the title starts after the logo, which is wider than the first column. */
const TITLE_INDENT = 15;
export const titleRow = (title: string, columns: number, titleColumn: number): Row =>
  Array.from({ length: columns }, (_, index): CellObject => ({
    ...(index === titleColumn ? { value: title, type: String, align: 'left', indent: TITLE_INDENT } : {}),
    height: TITLE_HEIGHT, fontSize: 18, fontWeight: 'bold', textColor: '#1A1A2E', alignVertical: 'center',
  }));

export function logoPicture() {
  const bytes = Uint8Array.from(atob(logo.slice(logo.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  return {
    content: bytes.buffer, contentType: 'image/png', width: 450, height: 120, dpi: 288, // 150 x 40 on screen
    anchor: { row: 1, column: 1 }, offsetX: 18, offsetY: 12 * 2, title: 'UniHub', description: 'UniHub',
  };
}

interface Column {
  name: string;
  width: number;
  isScore?: boolean;
  cell: (program: ComparisonProgram) => CellObject;
}

/** The first columns, which are on every printed page. */
const REPEATED = 3;
/** How wide a printed page is, in characters. */
const PAGE_WIDTH = 245;

/** The columns after which a new page starts: at the end of each section, and before a page is too wide. */
function pageBreaks(widths: number[], sections: number[]): number[] {
  const repeated = widths.slice(0, REPEATED).reduce((sum, width) => sum + width, 0);
  const breaks: number[] = [];
  let used = repeated;
  for (let column = REPEATED; column < widths.length; column++) {
    if (sections.includes(column) || used + widths[column] > PAGE_WIDTH) {
      breaks.push(column);
      used = repeated;
    }
    used += widths[column];
  }
  return breaks;
}

/** The best of the selected programs, or of the whole file when there is nothing to choose between. Only ranked ones count. */
function bestMatch(programs: ComparisonProgram[], selected: number[]) {
  const ranked = programs.filter((program) => program.rank !== null);
  const compared = ranked.filter((program) => selected.includes(program.program_id));
  const [best] = [...(compared.length > 1 ? compared : ranked)].sort((a, b) => a.rank - b.rank);
  return { best, isOfCompared: compared.length > 1 };
}

/** `selected` holds the IDs of the programs in the comparison. */
export async function createExcelBlob(data: ComparisonExport, selected: number[] = []): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const view = comparisonView(copy, data);
  const programs = byUniversity(data.programs);
  const { best, isOfCompared } = bestMatch(programs, selected);
  /** The cells that name the best match have a gold background. */
  const highlighted = (program: ComparisonProgram, cell: CellObject): CellObject =>
    (program === best ? { ...cell, backgroundColor: GOLD } : cell);

  const factCell = (program: ComparisonProgram, key: string) => {
    const fact = program.facts[key];
    if (!isKnown(fact)) return missing(c.unknown);
    return typeof fact.value === 'number' ? number(fact.value, '0.##') : text(factText(copy, key, fact));
  };
  const known = (value?: string | null) => (value ? text(value) : missing(c.unknown));
  /** One item on each line. */
  const listed = (items: string[]) => (items.length ? text(items.map((item) => `• ${item}`).join('\n')) : missing(c.none));
  const statusCell = (fact: ComparisonProgram['facts'][string]): CellObject => {
    if (!isKnown(fact)) return missing(c.unknown);
    const [textColor, backgroundColor] = {
      verified: ['#14532D', '#E4F5EA'], our_reading: ['#1D4F8C', '#E6EEF8'],
    }[fact.status as string] ?? ['#6B3E00', '#FFF5DD'];
    return { ...text(statusText(copy, fact)), textColor, backgroundColor };
  };

  const place = (p: ComparisonProgram) => (p.rank === null ? missing(view.place(p)) : number(p.rank, '0'));
  /** The name, and below it what is special about the program. */
  const nameLines = (p: ComparisonProgram) =>
    [p.program_name, p === best && (isOfCompared ? c.excel.bestCompared : c.excel.bestInResults), view.tag(p)].filter(Boolean).join('\n');

  const partNames = programs.length ? view.parts(programs[0]) : [];
  const beforeFacts: Column[] = [
    { name: c.excel.rank, width: view.isCriteria ? 12 : 8, cell: place },
    { name: c.excel.program, width: 32, cell: (p) => highlighted(p, {
      ...text(nameLines(p)),
      fontWeight: 'bold',
    }) },
    {
      name: c.excel.score, width: 17, isScore: true,
      cell: (p) => (p.match_score === null ? missing(view.index(p))
        : highlighted(p, { ...number(Math.round(p.match_score), '0'), fontWeight: 'bold', fontSize: 14, textColor: '#1D5FA8' })),
    },
    { name: c.excel.university, width: 40, cell: (p) => highlighted(p, text(p.university_name)) },
    ...(view.isCriteria ? [{
      name: c.criteria.knownCriteria, width: 13,
      cell: ({ coverage: { known: count, answered } }: ComparisonProgram) => (answered ? text(c.rank(count, answered)) : missing(c.none)),
    }] : []),
  ];
  const columns: Column[] = [
    ...beforeFacts,
    ...view.factColumns.map((key) => ({
      name: c.facts[key], width: 16, cell: (p: ComparisonProgram) => factCell(p, key),
    })),
    ...partNames.map(({ name, max }, index) => ({
      name: `${name} (max ${max})`,
      width: 17,
      isScore: true,
      cell: (p: ComparisonProgram) => {
        const { status, points, score } = view.parts(p)[index];
        if (points === null) return missing(score);
        const cell = number(Math.round(points * 10) / 10, '0.0');
        // The middle value that is used without an answer or data is not a match.
        return status === 'neutral' ? { ...cell, textColor: '#5F6675' } : cell;
      },
    })),
    ...(programs.length ? view.lists(programs[0]) : []).map(({ title }, index) => ({
      name: title, width: view.isCriteria ? 30 : index === 0 ? 46 : 44, cell: (p: ComparisonProgram) => listed(view.lists(p)[index].items),
    })),
    ...programs.slice(0, 1).map((program) => ({
      name: view.care(program).title, width: 46, cell: (p: ComparisonProgram) => listed(view.care(p).items),
    })),
    { name: c.website, width: 32, cell: (p) => known(p.official_url) },
  ];

  const widths = columns.map(({ width }) => width);
  const factWidths = [widths[0], 40, 47, 40, 22, 17, 16, 16, 32];
  const factRows: Row[] = programs.flatMap((program, position) => view.facts.map((key) => {
    const fact = program.facts[key];
    return striped(spaced([
      place(program),
      text(program.program_name),
      text(program.university_name),
      text(c.facts[key]),
      { ...factCell(program, key), align: 'left', indent: 1 },
      statusCell(fact),
      known(fact?.academic_year),
      known(fact?.retrieved_at),
      known(fact?.source_url),
    ], factWidths, 7), position);
  }));

  const about = [
    ...(view.fileNotice ? [view.fileNotice] : []),
    `${view.scoreMeaning} ${c.notAdmission}`,
    ...view.excelNotes,
  ];

  const look = { showGridLines: false, orientation: 'landscape' as const, images: [logoPicture()] };
  /** Separate pages for facts, score parts, and points. */
  const firstPart = beforeFacts.length + view.factColumns.length;
  const print = printing(
    [{ columns: '$A:$C', breaks: pageBreaks(widths, [firstPart, firstPart + partNames.length]), scale: 55 }, {}, {}],
    [c.excel.sheets.programs, c.excel.sheets.facts, c.excel.sheets.about],
  );
  return writeXlsxFile([
    {
      sheet: c.excel.sheets.programs,
      data: [
        titleRow(c.pdf.title, columns.length, 1),
        spaced(columns.map((column) => header(column.name, column.isScore)), widths),
        ...programs.map((p, position) => striped(spaced(columns.map((column) => column.cell(p)), widths), position)),
      ],
      columns: widths.map((width) => ({ width })),
      stickyRowsCount: 2,
      stickyColumnsCount: REPEATED,
      ...look,
    },
    {
      sheet: c.excel.sheets.facts,
      data: [
        titleRow(c.pdf.title, 9, 1),
        [c.excel.rank, c.excel.program, c.excel.university, c.excel.fact, c.excel.value, c.excel.status,
          c.excel.academicYear, c.excel.retrieved, c.excel.source].map((name) => ({ ...header(name), height: ROW_LINE + ROW_PADDING })),
        ...factRows,
      ],
      columns: factWidths.map((width) => ({ width })),
      stickyRowsCount: 2,
      ...look,
    },
    {
      sheet: c.excel.sheets.about,
      data: [
        // One column, so the title starts after the logo. Excel does not fit the height of merged cells.
        [{ ...titleRow(c.pdf.title, 1, 0)[0] as CellObject, align: 'left', indent: 21 }],
        [{ ...header(c.excel.sheets.about), height: ROW_LINE + ROW_PADDING }],
        ...about.map((line) => spaced([text(line)], [110])),
      ],
      columns: [{ width: 110 }],
      stickyRowsCount: 2,
      ...look,
    },
  ], { ...FONT, features: [print] }).toBlob();
}
