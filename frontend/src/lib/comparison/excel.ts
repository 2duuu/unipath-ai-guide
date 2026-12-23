/** All matched programs as an Excel file, in the current interface language. */
import writeXlsxFile, { type CellObject, type Row } from 'write-excel-file/browser';
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { componentName, FACTS, factText, isKnown, noteText, pointTexts, statusText } from './text';

/** Text is always typed as text, so a value that starts with "=" is never a formula. */
const text = (value: string): CellObject => ({ value, type: String, wrap: true, alignVertical: 'top' });
const number = (value: number, format: string): CellObject => ({ value, type: Number, format, alignVertical: 'top' });
const header = (value: string): CellObject => ({ ...text(value), fontWeight: 'bold', backgroundColor: '#E8EAF6' });

interface Column {
  name: string;
  width: number;
  cell: (program: ComparisonProgram) => CellObject;
}

const MAIN_FACTS = [
  'faculty', 'city', 'degree_level', 'duration_years', 'teaching_language', 'tuition_annual_eur',
  'accommodation_monthly_eur', 'university_type', 'ownership',
];

export async function createExcelBlob(data: ComparisonExport): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const programs = [...data.programs].sort((a, b) => a.rank - b.rank);

  const factCell = (program: ComparisonProgram, key: string) => {
    const fact = program.facts[key];
    return isKnown(fact) && typeof fact.value === 'number'
      ? number(fact.value, '0.##')
      : text(factText(copy, key, fact));
  };
  const joined = (items: string[]) => text(items.join('; ') || c.none);

  const columns: Column[] = [
    { name: c.excel.rank, width: 7, cell: (p) => number(p.rank, '0') },
    { name: c.excel.program, width: 34, cell: (p) => text(p.program_name) },
    { name: c.excel.university, width: 38, cell: (p) => text(p.university_name) },
    ...MAIN_FACTS.map((key) => ({
      name: c.facts[key], width: 17, cell: (p: ComparisonProgram) => factCell(p, key),
    })),
    { name: c.excel.score, width: 18, cell: (p) => number(Math.round(p.match_score), '0') },
    ...(programs[0]?.components ?? []).map((component, index) => ({
      name: `${componentName(copy, component)} (max ${component.max_points})`,
      width: 16,
      cell: (p: ComparisonProgram) => {
        const { status, points } = p.components[index];
        return status === 'not_scored' ? text(c.notScored) : number(Math.round(points * 10) / 10, '0.0');
      },
    })),
    { name: c.strengths, width: 48, cell: (p) => joined(pointTexts(copy, p.strengths)) },
    { name: c.weaknesses, width: 40, cell: (p) => joined(pointTexts(copy, p.weaknesses)) },
    {
      name: c.excel.care,
      width: 60,
      cell: (p) => joined(p.components.filter((item) => item.note)
        .map((item) => `${componentName(copy, item)}: ${noteText(copy, item).replace(/\.$/, '')}`)),
    },
    { name: c.website, width: 32, cell: (p) => text(p.official_url ?? c.unknown) },
  ];

  const factRows: Row[] = programs.flatMap((program) => FACTS.map((key) => {
    const fact = program.facts[key];
    return [
      number(program.rank, '0'),
      text(program.program_name),
      text(program.university_name),
      text(c.facts[key]),
      factCell(program, key),
      text(statusText(copy, fact)),
      text(fact?.academic_year ?? c.unknown),
      text(fact?.retrieved_at ?? c.unknown),
      text(fact?.source_url ?? c.unknown),
    ];
  }));

  const about = [
    `${c.scoreMeaning} ${c.notAdmission}`,
    c.about.ranking(data.total),
    c.about.unknown,
    c.about.unverified,
    c.about.points,
    c.rounded,
  ];

  return writeXlsxFile([
    {
      sheet: c.excel.sheets.programs,
      data: [columns.map((column) => header(column.name)), ...programs.map((p) => columns.map((column) => column.cell(p)))],
      columns: columns.map(({ width }) => ({ width })),
      stickyRowsCount: 1,
      stickyColumnsCount: 2,
    },
    {
      sheet: c.excel.sheets.facts,
      data: [
        [c.excel.rank, c.excel.program, c.excel.university, c.excel.fact, c.excel.value, c.excel.status,
          c.excel.academicYear, c.excel.retrieved, c.excel.source].map(header),
        ...factRows,
      ],
      columns: [7, 34, 38, 34, 22, 14, 16, 16, 30].map((width) => ({ width })),
      stickyRowsCount: 1,
    },
    {
      sheet: c.excel.sheets.about,
      data: [[header(c.excel.sheets.about)], ...about.map((line) => [text(line)])],
      columns: [{ width: 110 }],
    },
  ]).toBlob();
}
