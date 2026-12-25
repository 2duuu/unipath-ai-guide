/** What a student wrote in the training, in the account. Contract: docs/decisions/0028-cv-and-letter-training.md */
import api, { handleApiError } from '@/services/api';

/** The five sections that count, in the order of the CV. */
export const CV_SECTIONS = ['education', 'projects', 'activities', 'languages', 'skills'] as const;
export type CvSection = (typeof CV_SECTIONS)[number];
export const CV_PARTS = ['contact', ...CV_SECTIONS] as const;
export type CvPart = (typeof CV_PARTS)[number];

export const LEVELS = ['', 'native', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

/** Texts by the name of their field. The contact details are one entry, a section is a list of them. */
export type Entry = Record<string, string>;
export type Content = Entry | Entry[];

export interface SavedPart {
  content: Content;
  /** Changes at each save. */
  revision: string;
  saved_at: string;
}

export interface Training {
  /** Whether the package lets the student write. */
  can_edit: boolean;
  /** Only the parts that were saved. */
  cv: Partial<Record<CvPart, SavedPart>>;
}

type Headers = Record<string, string>;

/** The headers come from the caller, because a last save can still be on its way after the student has signed out. */
const request = async <T>(method: 'get' | 'put' | 'delete', url: string, headers: Headers, data?: object): Promise<T> => {
  try {
    return (await api.request<T>({ method, url, data, headers })).data;
  } catch (error) {
    return handleApiError(error);
  }
};

const CV = '/api/training/cv';
export const getTraining = (headers: Headers) => request<Training>('get', '/api/training', headers);
export const putCvPart = (part: CvPart, content: Content, revision: string | null, headers: Headers) =>
  request<SavedPart>('put', `${CV}/${part}`, headers, { content, revision });
export const removeCv = (headers: Headers) => request<{ deleted: true }>('delete', CV, headers);
