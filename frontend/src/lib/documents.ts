/** The document checklist of an application. Contract: docs/decisions/0024-document-checklist.md */
import type { Copy } from '@/i18n';
import type { ApplicationDate, ApplicationDocument, Entries } from '@/services/applications';

/** A date of the student, or the due date of a document in the form of one. */
export type DatedEntry = ApplicationDate & { isDocument?: true };

/** A date and a document can have the same ID. */
export const keyOf = ({ id, isDocument }: DatedEntry) => (isDocument ? `document-${id}` : `date-${id}`);

export const documentName = ({ kind, name }: Pick<ApplicationDocument, 'kind' | 'name'>, copy: Copy): string =>
  kind ? copy.documents.kinds[kind] : name ?? '';

/** Ready or sent. */
export const isReady = ({ status }: ApplicationDocument) => status === 'ready' || status === 'sent';

export const documentsOf = (documents: ApplicationDocument[], applicationId: number) =>
  documents.filter((document) => document.application_id === applicationId);

/** The due dates as dates without a time, so that they are shown wherever dates are. */
export const dueDates = (documents: ApplicationDocument[], copy: Copy): DatedEntry[] =>
  documents.flatMap((document) => (document.due_date ? [{
    id: document.id,
    isDocument: true as const,
    application_id: document.application_id,
    title: copy.documents.asDate(documentName(document, copy)),
    date: document.due_date,
    time: null,
    time_zone: null,
    note: document.note,
    done: isReady(document),
    created_at: document.created_at,
    source: document.source,
    source_url: document.source_url,
    academic_year: document.academic_year,
  }] : []));

export const allDates = ({ dates, documents }: Entries, copy: Copy): DatedEntry[] => [...dates, ...dueDates(documents, copy)];

const MAX_SHEETS = 6;

/** The folder's sheets, and how many of them are filled: all only when everything is ready, and at least one as soon as one is. */
export function sheetsOf(ready: number, total: number): { sheets: number; filled: number } {
  const sheets = Math.min(total, MAX_SHEETS);
  if (ready === total) return { sheets, filled: sheets };
  const share = Math.floor((ready * sheets) / total);
  return { sheets, filled: Math.min(sheets - 1, Math.max(ready > 0 ? 1 : 0, share)) };
}
