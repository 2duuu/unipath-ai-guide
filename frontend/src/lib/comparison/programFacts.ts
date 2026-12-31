/** The facts of real programs that are lists and objects, as words. Contract: docs/decisions/0037-real-programs-in-the-catalog.md */
import type { Copy } from '@/i18n';
import type { FactValue, KnownDeadline } from '@/types/quiz';

export const DEADLINES = 'application_deadlines';

/** "2027-05-01" or, without a year, "05-01". */
const dayText = (copy: Copy, day: string, showYear = day.length > 5): string =>
  // 2028 has a 29 February. UTC, so that the day is the same everywhere.
  new Date(`${day.length > 5 ? day : `2028-${day}`}T00:00:00Z`).toLocaleDateString(copy.meta.locale, {
    day: 'numeric', month: 'long', ...(showYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });

/** One deadline, for example "Early round: 1 December 2026 (EU and EEA students)". */
export function deadlineText(copy: Copy, { start, who, round, date, month_day, opens, if: condition }: KnownDeadline): string {
  const t = copy.comparison.deadlines;
  const last = date ?? month_day;
  const days = opens
    ? t.period(dayText(copy, opens, !!date && opens.slice(0, 4) !== date.slice(0, 4)), dayText(copy, last))
    : dayText(copy, last);
  const labels = [start === 'february' && t.february, round === 'early' && t.early, condition === 'housing' && t.housing];
  return [...labels.filter(Boolean), `${date ? days : t.noYear(days)} (${t.who[who]})`].join(': ');
}

/**
 * The date that "Track deadline" fills in: the only regular one with a year for the September start that students from the EU can
 * use, if it is not over. `today` is the student's own date.
 */
export function suggestedDate(deadlines: KnownDeadline[], today: string): string {
  const fitting = deadlines.filter(({ start, who, round, date, if: condition }) =>
    date && start === 'september' && round === 'regular' && who !== 'other' && !condition);
  const [only] = fitting;
  return fitting.length === 1 && only.date >= today ? only.date : '';
}

/** The profiles' names in Romania, in both languages. */
const PROFILES = { real: 'Real', uman: 'Uman' };

type Details = Exclude<FactValue, string | number | boolean | KnownDeadline[]>;

/** Facts with several details, by name. */
const TEXTS: Record<string, (copy: Copy, details: Details) => string> = {
  semester_fee_eur: (copy, { amount, includes_ticket }) =>
    copy.comparison.semesterFee(copy.format.price(amount), includes_ticket === true),
  places: (copy, { count, selection }) => copy.comparison.places(count ?? null, selection ?? null),
  bac_profiles: (copy, { accepted, theoretical_only }) => {
    const { or, theoreticalOnly } = copy.comparison.bacProfiles;
    const profiles = accepted.map((profile) => PROFILES[profile]).reduce(or);
    return theoretical_only ? theoreticalOnly(profiles) : profiles;
  },
  extra_language: (copy, { language, level }) =>
    copy.comparison.extraLanguage(new Intl.DisplayNames(copy.meta.locale, { type: 'language' }).of(language), level ?? null),
};

export function detailsText(copy: Copy, key: string, value: FactValue): string {
  if (Array.isArray(value)) return value.map((deadline) => deadlineText(copy, deadline)).join('; ');
  return TEXTS[key]?.(copy, value as Details) ?? copy.comparison.unknown;
}

/** "Delft, Netherlands" with the country in the page's language. A country without a translation stays as it is. */
export const placeText = (copy: Copy, place: string): string => {
  const start = place.lastIndexOf(', ') + 2;
  return start < 2 ? place : place.slice(0, start) + countryText(copy, place.slice(start));
};
export const countryText = (copy: Copy, country: string): string => copy.comparison.countries[country] ?? country;
