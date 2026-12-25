/** The student's applications and dates in the account. Contracts: docs/decisions/0021-applications-and-deadlines.md and 0022 */
import api, { authHeaders, handleApiError } from '@/services/api';

const APPLICATIONS = '/api/applications';
const DATES = '/api/application-dates';
const SETTINGS = '/api/application-settings';

/** How many days before a date the student wants to be reminded. */
export const REMINDER_DAYS = [7, 3, 1] as const;
export type ReminderDays = (typeof REMINDER_DAYS)[number];

export interface Application {
  id: number;
  /** Null if the student typed the names. */
  program_id: number | null;
  program_name: string;
  university_name: string;
  created_at: string;
}

export interface DateValues {
  /** Null for a personal date. */
  application_id: number | null;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, together with its IANA time zone, or both null. */
  time: string | null;
  time_zone: string | null;
  note: string | null;
}

export interface ApplicationDate extends DateValues {
  id: number;
  done: boolean;
  /** When the student added it, in UTC, or null if that is not known. */
  created_at: string | null;
  source: 'student';
  source_url: null;
  academic_year: null;
}

export interface Entries {
  /** Whether the package lets the student add and change entries. */
  can_edit: boolean;
  applications: Application[];
  dates: ApplicationDate[];
  reminder_days: ReminderDays;
}

export type NewApplication = { program_id: number } | { program_name: string; university_name: string };

const request = async <T>(method: 'get' | 'post' | 'put' | 'delete', url: string, data?: object): Promise<T> => {
  try {
    return (await api.request<T>({ method, url, data, headers: authHeaders() })).data;
  } catch (error) {
    return handleApiError(error);
  }
};

export const getEntries = () => request<Entries>('get', APPLICATIONS);
export const postApplication = (values: NewApplication) => request<Application>('post', APPLICATIONS, values);
export const removeApplication = (id: number) => request<{ deleted: true }>('delete', `${APPLICATIONS}/${id}`);
export const postDate = (values: DateValues) => request<ApplicationDate>('post', DATES, values);
export const putDate = (id: number, values: DateValues & { done: boolean }) =>
  request<ApplicationDate>('put', `${DATES}/${id}`, values);
export const removeDate = (id: number) => request<{ deleted: true }>('delete', `${DATES}/${id}`);
export const putReminderDays = (days: ReminderDays) =>
  request<{ reminder_days: ReminderDays }>('put', SETTINGS, { reminder_days: days });
