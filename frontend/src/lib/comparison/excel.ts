/** All matched programs as an Excel file, in the current interface language. */
import writeXlsxFile, { type CellObject, type Row } from 'write-excel-file/browser';
import logo from '@/assets/unihub-logo.png?inline';
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { byUniversity, componentName, FACTS, factText, isKnown, noteText, pointTexts, statusText } from './text';

const LINE = '#D5DCE8';
const border = { borderColor: LINE, borderStyle: 'thin' } as const;

/** Text is always typed as text, so a value that starts with "=" is never a formula. */
const text = (value: string): CellObject => ({ value, type: String, wrap: true, alignVertical: 'top', ...border });
const number = (value: number, format: string): CellObject => ({ value, type: Number, format, align: 'center', alignVertical: 'top', ...border });
/** "Unknown", "Not scored" and "None". */
const missing = (value: string): CellObject => ({ ...text(value), textColor: '#5F6675', fontStyle: 'italic' });

const HEADER = { facts: '#1F3A5F', score: '#1D5FA8', strengths: '#1E6B45', weaknesses: '#8A4B0F', care: '#565A6E' };
type Group = keyof typeof HEADER;
const header = (value: string, group: Group = 'facts'): CellObject => ({
  ...text(value), fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: HEADER[group], alignVertical: 'center',
});

/** Five blues, darker for a larger share of the maximum. */
const BLUES = ['#F3F8FE', '#DCEBFB', '#BAD8F6', '#8FC0F0', '#62A5E8'];
const scored = (value: number, max: number, format: string): CellObject => ({
  ...number(value, format),
  textColor: '#10233C',
  backgroundColor: BLUES[Math.max(0, Math.min(BLUES.length - 1, Math.floor((value / max) * BLUES.length)))],
});

/** The middle value that is used without data or an answer. It is not a match, so it is not blue. */
const neutral = (value: number): CellObject => ({ ...number(value, '0.0'), textColor: '#474D5C', backgroundColor: '#ECEEF2' });

/** The row with the logo and the title, above the header of each sheet. */
const TITLE_HEIGHT = 42;
const titleRow = (title: string, columns: number, titleColumn: number): Row =>
  Array.from({ length: columns }, (_, index): CellObject => ({
    ...(index === titleColumn ? { value: title, type: String } : {}),
    height: TITLE_HEIGHT, fontSize: 16, fontWeight: 'bold', textColor: '#1A1A2E', alignVertical: 'center',
  }));

function logoPicture() {
  const bytes = Uint8Array.from(atob(logo.slice(logo.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  return {
    content: bytes.buffer, contentType: 'image/png', width: 450, height: 120, dpi: 288, // 150 x 40 on screen
    anchor: { row: 1, column: 1 }, offsetX: 18, offsetY: 24, title: 'UniHub', description: 'UniHub',
  };
}

interface Column {
  name: string;
  width: number;
  group?: Group;
  cell: (program: ComparisonProgram) => CellObject;
}

const MAIN_FACTS = [
  'faculty', 'city', 'degree_level', 'duration_years', 'teaching_language', 'tuition_annual_eur',
  'accommodation_monthly_eur', 'university_type', 'ownership',
];

export async function createExcelBlob(data: ComparisonExport): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const programs = byUniversity(data.programs);

  const factCell = (program: ComparisonProgram, key: string) => {
    const fact = program.facts[key];
    if (!isKnown(fact)) return missing(c.unknown);
    return typeof fact.value === 'number' ? number(fact.value, '0.##') : text(factText(copy, key, fact));
  };
  const known = (value?: string | null) => (value ? text(value) : missing(c.unknown));
  const joined = (items: string[]) => (items.length ? text(items.join('; ')) : missing(c.none));
  const statusCell = (fact: ComparisonProgram['facts'][string]): CellObject => {
    if (!isKnown(fact)) return missing(c.unknown);
    return {
      ...text(statusText(copy, fact)),
      ...(fact.status === 'verified'
        ? { textColor: '#14532D', backgroundColor: '#DDF3E4' } : { textColor: '#6B3E00', backgroundColor: '#FFF0CC' }),
    };
  };

  const columns: Column[] = [
    { name: c.excel.rank, width: 7, cell: (p) => number(p.rank, '0') },
    { name: c.excel.program, width: 34, cell: (p) => ({ ...text(p.program_name), fontWeight: 'bold' }) },
    { name: c.excel.university, width: 38, cell: (p) => text(p.university_name) },
    ...MAIN_FACTS.map((key) => ({
      name: c.facts[key], width: 17, cell: (p: ComparisonProgram) => factCell(p, key),
    })),
    {
      name: c.excel.score, width: 18, group: 'score',
      cell: (p) => ({ ...scored(Math.round(p.match_score), 100, '0'), fontWeight: 'bold' }),
    },
    ...(programs[0]?.components ?? []).map((component, index) => ({
      name: `${componentName(copy, component)} (max ${component.max_points})`,
      width: 16,
      group: 'score' as const,
      cell: (p: ComparisonProgram) => {
        const { status, points, max_points } = p.components[index];
        if (status === 'not_scored') return missing(c.notScored);
        const rounded = Math.round(points * 10) / 10;
        return status === 'neutral' ? neutral(rounded) : scored(rounded, max_points, '0.0');
      },
    })),
    { name: c.strengths, width: 48, group: 'strengths', cell: (p) => joined(pointTexts(copy, p.strengths)) },
    { name: c.weaknesses, width: 40, group: 'weaknesses', cell: (p) => joined(pointTexts(copy, p.weaknesses)) },
    {
      name: c.excel.care,
      width: 60,
      group: 'care',
      cell: (p) => joined(p.components.filter((item) => item.note)
        .map((item) => `${componentName(copy, item)}: ${noteText(copy, item).replace(/\.$/, '')}`)),
    },
    { name: c.website, width: 32, cell: (p) => known(p.official_url) },
  ];

  const factRows: Row[] = programs.flatMap((program) => FACTS.map((key) => {
    const fact = program.facts[key];
    return [
      number(program.rank, '0'),
      text(program.program_name),
      text(program.university_name),
      text(c.facts[key]),
      factCell(program, key),
      statusCell(fact),
      known(fact?.academic_year),
      known(fact?.retrieved_at),
      known(fact?.source_url),
    ];
  }));

  const about = [
    `${c.scoreMeaning} ${c.notAdmission}`,
    c.about.ranking(data.total),
    c.about.unknown,
    c.about.unverified,
    c.about.points,
    c.about.colors,
    c.about.otherColors,
    c.rounded,
  ];

  const look = { showGridLines: false, images: [logoPicture()] };
  return writeXlsxFile([
    {
      sheet: c.excel.sheets.programs,
      data: [
        titleRow(c.pdf.title, columns.length, 2),
        columns.map((column) => header(column.name, column.group)),
        ...programs.map((p) => columns.map((column) => column.cell(p))),
      ],
      columns: columns.map(({ width }) => ({ width })),
      stickyRowsCount: 2,
      stickyColumnsCount: 2,
      ...look,
    },
    {
      sheet: c.excel.sheets.facts,
      data: [
        titleRow(c.pdf.title, 9, 2),
        [c.excel.rank, c.excel.program, c.excel.university, c.excel.fact, c.excel.value, c.excel.status,
          c.excel.academicYear, c.excel.retrieved, c.excel.source].map((name) => header(name)),
        ...factRows,
      ],
      columns: [7, 34, 38, 34, 22, 14, 16, 16, 30].map((width) => ({ width })),
      stickyRowsCount: 2,
      ...look,
    },
    {
      sheet: c.excel.sheets.about,
      data: [
        // One column, so the title starts after the logo. Excel does not fit the height of merged cells.
        [{ ...titleRow(c.pdf.title, 1, 0)[0] as CellObject, align: 'left', indent: 20 }],
        [header(c.excel.sheets.about)],
        ...about.map((line) => [text(line)]),
      ],
      columns: [{ width: 110 }],
      stickyRowsCount: 2,
      ...look,
    },
  ]).toBlob();
}
