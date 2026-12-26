/** What a student wrote in the training, in the account. Contract: docs/decisions/0028-cv-and-letter-training.md and 0029 */
import api, { handleApiError } from '@/services/api';

/** The sections, in the order that a CV has at first. */
export const CV_SECTIONS = ['education', 'projects', 'activities', 'awards', 'languages', 'skills'] as const;
export type CvSection = (typeof CV_SECTIONS)[number];
/** Where the student writes. */
export const CV_TEXTS = ['contact', ...CV_SECTIONS] as const;
export type CvText = (typeof CV_TEXTS)[number];
/** What is saved, each by itself. */
export const CV_PARTS = [...CV_TEXTS, 'layout'] as const;
export type CvPart = (typeof CV_PARTS)[number];

export const LEVELS = ['', 'native', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

/** Texts by the name of their field. The contact details are one entry, a section is a list of them. */
export type Entry = Record<string, string>;
export type TextContent = Entry | Entry[];

export const DESIGNS = ['modern', 'classic', 'compact'] as const;
export const COLORS = ['blue', 'navy', 'green', 'burgundy', 'graphite'] as const;
/** How the CV looks. */
export interface Layout {
  /** Every section once. */
  order: CvSection[];
  design: (typeof DESIGNS)[number];
  color: (typeof COLORS)[number];
}
export type Content = TextContent | Layout;

export interface SavedPart {
  content: Content;
  /** Changes at each save. */
  revision: string;
  saved_at: string;
}

export interface Training {
  /** Whether the package lets the student write. */
  can_edit: boolean;
  /** The AI service that can rephrase, or null when there is none for this student. */
  rephrase: { service: string } | null;
  /** Only the parts that were saved. */
  cv: Partial<Record<CvPart, SavedPart>>;
}

type Headers = Record<string, string>;

/** The headers come from the caller, because a last save can still be on its way after the student has signed out. */
const request = async <T>(method: 'get' | 'put' | 'post' | 'delete', url: string, headers: Headers, data?: object, timeout?: number): Promise<T> => {
  try {
    return (await api.request<T>({ method, url, data, headers, ...(timeout && { timeout }) })).data;
  } catch (error) {
    return handleApiError(error);
  }
};

const CV = '/api/training/cv';
export const getTraining = (headers: Headers) => request<Training>('get', '/api/training', headers);
export const putCvPart = (part: CvPart, content: Content, revision: string | null, headers: Headers) =>
  request<SavedPart>('put', `${CV}/${part}`, headers, { content, revision });
export interface RephraseAnswer {
  question: string;
  /** Empty when it was skipped. */
  answer: string;
}
export type RephraseFailure = 'no_facts' | 'disabled' | 'budget_exceeded' | 'provider_unavailable' | 'invalid_output';
/** One of the three. Contract: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md */
export interface Rephrased {
  question: string | null;
  suggestions: string[];
  fallback_reason: RephraseFailure | null;
}
export const rephraseEntry = (
  entry: { section: CvSection; title: string; text: string; language: 'en' | 'ro'; answers: RephraseAnswer[] }, headers: Headers,
) => request<Rephrased>('post', '/api/training/rephrase', headers, entry);
export type InterviewTopic = 'part' | 'amount' | 'change' | 'learned';
export interface InterviewAnswer extends RephraseAnswer {
  about: InterviewTopic;
}
/** Without a question of the AI, the page asks its own. Contract: docs/decisions/0032-interview-for-a-cv-entry.md */
export interface Interviewed extends Rephrased {
  about: InterviewTopic | null;
}
/** The server may ask the AI twice, and try each time again. */
const INTERVIEW_TIMEOUT = 60_000;
export const interviewEntry = (
  entry: { section: CvSection; title: string; text: string; language: 'en' | 'ro'; ask_in: 'en' | 'ro'; answers: InterviewAnswer[]; write: boolean }, headers: Headers,
) => request<Interviewed>('post', '/api/training/interview', headers, entry, INTERVIEW_TIMEOUT);
export const removeCv = (headers: Headers) => request<{ deleted: true }>('delete', CV, headers);
