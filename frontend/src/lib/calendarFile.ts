/** The student's dates as an iCalendar file (RFC 5545). Contract: docs/decisions/0022-reminders-and-calendar-file.md */
import type { Copy } from '@/i18n';
import type { Deadline } from '@/lib/deadlines';
import { REMINDER_DAYS, type ReminderDays } from '@/services/applications';

const HOUR = 3_600_000;
/** A date without a time is reminded of at this hour. */
const MORNING = 9;
const MAX_LINE_BYTES = 75;

/** Whether the calendar file has it. */
export const isToCome = ({ date, isOver }: Deadline) => !date.done && !isOver;

const escaped = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const day = (date: string) => date.replace(/-/g, '');
const utc = (moment: number) => `${new Date(moment).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;

/** Continues a long line on the next ones, which start with a space. */
function folded(line: string): string {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > MAX_LINE_BYTES) {
      result += '\r\n ';
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

function alarms({ date: { title }, moment, day: ownDay }: Deadline, reminderDays: ReminderDays, now: number): string[] {
  const start = moment?.getTime() ?? new Date(ownDay.getFullYear(), ownDay.getMonth(), ownDay.getDate()).getTime();
  return REMINDER_DAYS.filter((days) => days <= reminderDays).flatMap((days) => {
    const hours = days * 24 - (moment ? 0 : MORNING);
    // Some calendars would show one that has passed at once.
    if (start - hours * HOUR <= now) return [];
    return [
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escaped(title)}`, `TRIGGER:${moment ? `-P${days}D` : `-PT${hours}H`}`, 'END:VALARM',
    ];
  });
}

export function calendarFile(
  /** Those to come. */
  dates: Deadline[], nameOf: (applicationId: number | null) => string, reminderDays: ReminderDays, now: number, copy: Copy,
): Blob {
  const t = copy.applications;
  const events = dates.flatMap((deadline) => {
    const { date: { id, application_id, title, date, time, time_zone, note }, moment } = deadline;
    const description = [nameOf(application_id), time && !moment && t.inZone(time, time_zone), note, t.addedByYou].filter(Boolean).join('\n');
    return [
      'BEGIN:VEVENT',
      `UID:application-date-${id}@unihub`,
      `DTSTAMP:${utc(now)}`,
      moment ? `DTSTART:${utc(moment.getTime())}` : `DTSTART;VALUE=DATE:${day(date)}`,
      `SUMMARY:${escaped(title)}`,
      `DESCRIPTION:${escaped(description)}`,
      'TRANSP:TRANSPARENT',
      ...alarms(deadline, reminderDays, now),
      'END:VEVENT',
    ];
  });
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UniHub//My applications//EN', ...events, 'END:VCALENDAR'];
  return new Blob([lines.map((line) => `${folded(line)}\r\n`).join('')], { type: 'text/calendar;charset=utf-8' });
}
