/** The chosen programs as a PDF, in the current interface language. */
import jsPDF from 'jspdf';
// jsPDF's own fonts cannot draw ă, ș and ț.
import regularFont from '@/assets/fonts/DejaVuSans.subset.ttf?inline';
import boldFont from '@/assets/fonts/DejaVuSans-Bold.subset.ttf?inline';
import { getCopy, getLanguage } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import {
  byUniversity, componentName, componentScore, FACTS, factText, isKnown, noteText, pointTexts, statusText,
} from './text';

const FONT = 'DejaVuSans';
const MARGIN = 18;
const PAGE = { width: 210, height: 297 };
const WIDTH = PAGE.width - 2 * MARGIN;
const BOTTOM = PAGE.height - 22;
/** Line height in mm for a font size in points. */
const lineHeight = (size: number) => size * 0.3528 * 1.35;

const INK = '#1a1a2e';
const MUTED = '#55556d';
const ACCENT = '#4f46a5';
const TRACK = '#e3e3ee';

interface TextStyle {
  size?: number;
  bold?: boolean;
  color?: string;
  x?: number;
  width?: number;
}

function createDocument(title: string): jsPDF {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  for (const [style, font] of [['normal', regularFont], ['bold', boldFont]]) {
    const file = `${FONT}-${style}.ttf`;
    pdf.addFileToVFS(file, font.slice(font.indexOf(',') + 1));
    pdf.addFont(file, FONT, style);
  }
  pdf.setFont(FONT, 'normal');
  pdf.setLanguage(getLanguage() === 'ro' ? 'ro' : 'en-GB');
  pdf.setProperties({ title });
  return pdf;
}

/** Writes from top to bottom and starts a new page when the current one is full. */
class Writer {
  y = MARGIN;

  constructor(readonly pdf: jsPDF) {}

  newPage() {
    this.pdf.addPage();
    this.y = MARGIN;
  }

  /** Keep the next `height` mm together. */
  ensure(height: number) {
    if (this.y + height > BOTTOM) this.newPage();
  }

  space(height: number) {
    this.y += height;
  }

  private style({ size = 10, bold = false, color = INK }: TextStyle) {
    this.pdf.setFont(FONT, bold ? 'bold' : 'normal');
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(color);
  }

  lines(value: string, style: TextStyle = {}): string[] {
    this.style(style);
    return this.pdf.splitTextToSize(value, style.width ?? WIDTH);
  }

  /** Wrapped text; moves down by its height. */
  text(value: string, style: TextStyle = {}) {
    const height = lineHeight(style.size ?? 10);
    for (const line of this.lines(value, style)) {
      this.ensure(height);
      this.style(style);
      this.pdf.text(line, style.x ?? MARGIN, this.y + height * 0.75);
      this.y += height;
    }
  }

  /** Two texts next to each other; moves down by the taller one. */
  row(left: string, right: string, split: number, rightStyle: TextStyle = {}) {
    const styles = [
      { size: 9.5, color: MUTED, width: split - 4 },
      { size: 9.5, ...rightStyle, x: MARGIN + split, width: WIDTH - split },
    ];
    const height = Math.max(...[left, right].map((value, i) => this.lines(value, styles[i]).length)) * lineHeight(9.5);
    this.ensure(height);
    const top = this.y;
    this.text(left, styles[0]);
    this.y = top;
    this.text(right, styles[1]);
    this.y = top + height + 0.8;
  }

  heading(value: string) {
    this.space(3);
    this.ensure(18);
    this.text(value, { size: 12, bold: true, color: ACCENT });
    this.space(1);
  }
}

export async function createPdfBlob(data: ComparisonExport): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const programs = byUniversity(data.programs);
  const pdf = createDocument(`UniHub - ${c.pdf.title}`);
  const out = new Writer(pdf);
  const index = (program: ComparisonProgram) => String(Math.round(program.match_score));

  // First page: what is compared and how to read it.
  out.text('UniHub', { size: 11, bold: true, color: ACCENT });
  out.text(c.pdf.title, { size: 20, bold: true });
  out.space(3);
  out.text(`${c.scoreMeaning} ${c.notAdmission}`);
  out.space(2);
  for (const line of [c.about.unknown, c.about.unverified, c.about.points, c.rounded]) {
    out.text(line, { size: 9.5, color: MUTED });
    out.space(1.2);
  }
  out.space(3);
  let university: number | null = null;
  for (const program of programs) {
    out.ensure(24);
    if (program.university_id !== university) {
      university = program.university_id;
      out.space(1.5);
      out.text(program.university_name, { size: 11, bold: true, color: ACCENT });
      out.space(1);
    }
    out.text(program.program_name, { size: 10.5, bold: true });
    out.text(`${c.scoreLabel}: ${index(program)}. ${c.rankLabel}: ${c.rank(program.rank, data.total)}.`, { size: 9.5 });
    out.space(3);
  }

  for (const program of programs) {
    out.newPage();
    out.text(program.program_name, { size: 17, bold: true });
    out.text(program.university_name, { size: 11, color: MUTED });
    out.space(3);
    out.text(`${c.scoreLabel}: ${index(program)}`, { size: 13, bold: true, color: ACCENT });
    out.text(`${c.rankLabel}: ${c.rank(program.rank, data.total)}. ${c.notAdmission}`, { size: 9.5 });

    out.heading(c.breakdown);
    for (const component of program.components) {
      const note = noteText(copy, component);
      out.ensure(lineHeight(9.5) * 2 + 4);
      out.row(componentName(copy, component), componentScore(copy, component), 60, { bold: true });
      // The bar repeats the number next to the name.
      const x = MARGIN + 90;
      const width = WIDTH - 90;
      const y = out.y - lineHeight(9.5) + 0.3;
      pdf.setFillColor(TRACK);
      pdf.rect(x, y, width, 2.6, 'F');
      const share = component.status === 'not_scored' ? 0 : component.points / component.max_points;
      if (share > 0) {
        pdf.setFillColor(component.status === 'scored' ? ACCENT : '#9a97c4');
        pdf.rect(x, y, width * Math.min(1, share), 2.6, 'F');
      }
      if (note) out.text(note, { size: 8.5, color: MUTED });
      out.space(note ? 1.8 : 0.8);
    }

    for (const [title, points] of [[c.strengths, program.strengths], [c.weaknesses, program.weaknesses]] as const) {
      out.heading(title);
      const texts = pointTexts(copy, points);
      if (!texts.length) out.text(c.none);
      for (const value of texts) out.text(`• ${value}`);
    }

    out.heading(c.factsTitle);
    for (const key of FACTS) {
      const fact = program.facts[key];
      const value = factText(copy, key, fact);
      out.row(c.facts[key], isKnown(fact) ? `${value} (${statusText(copy, fact)})` : value, 80);
    }
    out.row(c.website, program.official_url ?? c.unknown, 80);
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont(FONT, 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(MUTED);
    pdf.text(c.pdf.page(page, pages), PAGE.width - MARGIN, PAGE.height - 12, { align: 'right' });
  }
  return pdf.output('blob');
}
