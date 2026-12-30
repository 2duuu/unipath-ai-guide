/** What a student types into a field for a number. */
import { getLanguage } from '@/i18n';

/** null: nothing was typed. */
export type Typed = number | null | 'wrong';

/** A comma or a point before the cents. "1,000" is refused, because it could be one or a thousand. */
export function amountFrom(text: string): Typed {
  const typed = text.trim();
  if (!typed) return null;
  const value = Number(typed.replace(',', '.'));
  return /^\d+(?:[.,]\d{0,2})?$/.test(typed) && value <= 1_000_000 ? value : 'wrong';
}
export function rateFrom(text: string): Typed {
  const typed = text.trim();
  if (!typed) return null;
  const value = Number(typed.replace(',', '.'));
  return /^\d+(?:[.,]\d*)?$/.test(typed) && value > 0 && value <= 100_000 ? value : 'wrong';
}
export function wholeFrom(text: string, min: number, max: number): Typed {
  const typed = text.trim();
  if (!typed) return null;
  return /^\d{1,3}$/.test(typed) && Number(typed) >= min && Number(typed) <= max ? Number(typed) : 'wrong';
}
/** As it stands in a field. */
export const inField = (value: number | null): string =>
  (value === null ? '' : getLanguage() === 'ro' ? String(value).replace('.', ',') : String(value));

/** The student's own date as YYYY-MM-DD. */
export function ownDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
