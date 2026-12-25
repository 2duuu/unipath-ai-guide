/** A link that opens Google Calendar with a date filled in. Contract: docs/decisions/0022-reminders-and-google-calendar.md */
import type { Copy } from '@/i18n';
import type { Deadline } from '@/lib/deadlines';

const DAY = 86_400_000;
/** YYYYMMDD, or with the time YYYYMMDDTHHMMSSZ. */
const inUtc = (moment: number, length: 8 | 15) =>
  new Date(moment).toISOString().slice(0, 19).replace(/[-:]/g, '').slice(0, length) + (length === 15 ? 'Z' : '');

/** The student's note is left out, because it can be private. */
export function googleCalendarLink({ date: { title, date, time, time_zone }, moment }: Deadline, name: string, copy: Copy): string {
  const day = Date.parse(date);
  const dates = moment
    ? [inUtc(moment.getTime(), 15), inUtc(moment.getTime(), 15)]
    : [inUtc(day, 8), inUtc(day + DAY, 8)];
  const details = time && !moment ? `${name}\n${copy.applications.inZone(time, time_zone)}` : name;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: dates.join('/'), details });
  return `https://calendar.google.com/calendar/render?${params}`;
}
