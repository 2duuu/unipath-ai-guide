/** What is left until a date. Contract: "Page /applications" in docs/decisions/0021-applications-and-deadlines.md */
import type { Copy } from '@/i18n';
import type { ApplicationDate } from '@/services/applications';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The student's own time zone, an IANA name. */
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** How far the clocks of a time zone are ahead of UTC at a moment, in milliseconds. */
function offset(moment: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(moment);
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - moment;
}

/** The moment at which the clocks of a time zone show this, or null if the browser does not know the zone. */
export function momentOf(date: string, time: string, timeZone: string): number | null {
  const shown = Date.parse(`${date}T${time}:00Z`);
  try {
    const offsets = [offset(shown - DAY, timeZone), offset(shown + DAY, timeZone)];
    const fitting = offsets.map((each) => shown - each).filter((moment, index) => offset(moment, timeZone) === offsets[index]);
    // An hour that comes twice counts from its first time, so that nobody is late. One that is left out moves forward.
    return fitting.length ? Math.min(...fitting) : shown - offsets[0];
  } catch {
    return null;
  }
}

/** Noon of a calendar day for the student, which exists on every day. */
export function dayOf(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

/** Calendar days from one to another for the student, whatever the clocks do. */
function daysBetween(from: Date, to: Date): number {
  const number = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / DAY;
  return number(to) - number(from);
}

export type Group = 'overdue' | 'week' | 'month' | 'later' | 'done';
export const GROUPS: Group[] = ['overdue', 'week', 'month', 'later', 'done'];

export interface Deadline {
  date: ApplicationDate;
  /** For a date with a time. */
  moment: Date | null;
  /** The calendar day on which it is for the student. */
  day: Date;
  /** When it is over: at its time, or at the end of its day. */
  end: number;
  isOver: boolean;
  /** Calendar days until it, negative once it is over. */
  days: number;
  /** Started minutes until its time, or null without one. */
  minutes: number | null;
  group: Group;
}

function deadline(date: ApplicationDate, now: number): Deadline {
  const at = date.time && date.time_zone ? momentOf(date.date, date.time, date.time_zone) : null;
  const moment = at === null ? null : new Date(at);
  const day = moment ?? dayOf(date.date);
  const end = at ?? new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const isOver = end <= now;
  const days = daysBetween(new Date(now), day);
  const group = date.done ? 'done' : isOver ? 'overdue' : days <= 7 ? 'week' : days <= 30 ? 'month' : 'later';
  return { date, moment, day, end, isOver, days, minutes: at === null ? null : Math.ceil((at - now) / MINUTE), group };
}

/** All dates, the first to end first. */
export const deadlines = (dates: ApplicationDate[], now: number): Deadline[] =>
  dates.map((date) => deadline(date, now)).sort((a, b) => a.end - b.end || a.date.id - b.date.id);

export function whatIsLeft({ isOver, days, minutes }: Deadline, copy: Copy): string {
  const t = copy.applications.left;
  if (isOver) return days === 0 ? t.earlierToday : days === -1 ? t.yesterday : t.ago(-days);
  if (minutes === null) return days === 0 ? t.today : days === 1 ? t.tomorrow : t.in(t.days(days));
  const hours = Math.floor(minutes / 60);
  const [first, second] = hours >= 24
    ? [t.days(Math.floor(hours / 24)), hours % 24 && t.hours(hours % 24)]
    : [hours && t.hours(hours), minutes % 60 && t.minutes(minutes % 60)];
  return t.in([first, second].filter(Boolean).join(t.and));
}

/** Whether the bell shows it: not done, and overdue or within the days that the student chose. */
export const needsAttention = ({ date, isOver, days }: Deadline, reminderDays: number) => !date.done && (isOver || days <= reminderDays);
