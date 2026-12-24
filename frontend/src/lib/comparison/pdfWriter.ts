/** The document, colours and text flow that all pages of the comparison PDF share. */
import jsPDF from 'jspdf';
// jsPDF's own fonts cannot draw ă, ș and ț.
import regularFont from '@/assets/fonts/Inter.subset.ttf?inline';
import boldFont from '@/assets/fonts/Inter-Bold.subset.ttf?inline';
import { getLanguage } from '@/i18n';

export const FONT = 'Inter';
export const MARGIN = 18;
export const PAGE = { width: 210, height: 297 };
export const WIDTH = PAGE.width - 2 * MARGIN;
export const BOTTOM = PAGE.height - 22;
/** Line height in mm for a font size in points. */
export const lineHeight = (size: number) => size * 0.3528 * 1.35;

export const INK = '#1a1a2e';
export const MUTED = '#5f6675';
export const ACCENT = '#1d5fa8';
/** Behind white text, as the header rows of the Excel file. */
export const NAVY = '#1f3a5f';
export const TRACK = '#dfe6f0';
/** For invented values. */
export const WARNING = '#7a4500';

export interface TextStyle {
  size?: number;
  bold?: boolean;
  color?: string;
  x?: number;
  width?: number;
}

export function createDocument(title: string): jsPDF {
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
export class Writer {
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
