/** What a student wrote in the training, in the account. Contract: docs/decisions/0028-cv-and-letter-training.md, 0029, 0033 and 0034 */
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

/** The sections of a motivation letter, in their order. */
export const LETTER_SECTIONS = ['opening', 'field', 'experiences', 'program', 'next'] as const;
export type LetterSection = (typeof LETTER_SECTIONS)[number];
export const LETTER_PARTS = [...LETTER_SECTIONS, 'details'] as const;
export type LetterPart = (typeof LETTER_PARTS)[number];
/** What is asked in each section, in its order. */
export const LETTER_TOPICS = {
  opening: ['moment', 'interest', 'done', 'remember'],
  field: ['part', 'noticed', 'tried', 'question'],
  experiences: ['what', 'amount', 'hard', 'learned'],
  program: ['found', 'matters', 'fits', 'first'],
  next: ['learn', 'after', 'bring', 'last'],
} as const satisfies Record<LetterSection, readonly string[]>;
export interface LetterAnswer {
  /** One of the section's topics. */
  about: string;
  question: string;
  /** Empty when it was skipped. */
  answer: string;
}
export interface LetterText {
  answers: LetterAnswer[];
  text: string;
  /** The AI draft that the student last put into the text. */
  draft: string | null;
}
export interface LetterDetails {
  language: 'en' | 'ro';
  greeting: string;
  closing: string;
  name: string;
  email: string;
  phone: string;
  program: string;
  university: string;
  min: number | null;
  max: number | null;
  unit: 'words' | 'characters';
}

/** What helps with a recommendation letter. Contract: docs/decisions/0034-recommendation-letter.md */
export const RECOMMENDATION_PARTS = ['teacher', 'facts', 'request', 'draft'] as const;
export type RecommendationPart = (typeof RECOMMENDATION_PARTS)[number];
export interface Teacher {
  /** Who writes the letter: the teacher, or the student a draft that the teacher signs. */
  way: 'teacher' | 'draft';
  /** Of the fact sheet and the ready message. */
  language: 'ro' | 'en';
  name: string;
  subject: string;
  /** For the student only. */
  know: string;
}
export interface FactSheet {
  name: string;
  email: string;
  program: string;
  university: string;
  needed_by: string;
  send: string;
  work: string;
  achievements: string;
  plans: string;
  mention: string;
}
export interface RequestMessage {
  text: string;
}
export interface RecommendationDraft {
  language: 'ro' | 'en';
  name: string;
  /** Of the teacher. */
  position: string;
  greeting: string;
  knows: string;
  example: string;
  strengths: string;
  fit: string;
  closing: string;
}
/** The content of each part. */
export interface Recommendation {
  teacher: Teacher;
  facts: FactSheet;
  request: RequestMessage;
  draft: RecommendationDraft;
}
export type Content = TextContent | Layout | LetterText | LetterDetails | Recommendation[RecommendationPart];

export interface SavedPart {
  content: Content;
  /** Changes at each save. */
  revision: string;
  saved_at: string;
}

export interface Training {
  /** Whether the package lets the student write. */
  can_edit: boolean;
  /** The AI services that may get the student's text, in order, or null when there is none for this student. */
  rephrase: { services: string[] } | null;
  /** Only the parts that were saved. */
  cv: Partial<Record<CvPart, SavedPart>>;
  /** By the ID of the application. Only the parts that were saved. */
  letters: Record<string, Partial<Record<LetterPart, SavedPart>>>;
  /** As the letters. */
  recommendations: Record<string, Partial<Record<RecommendationPart, SavedPart>>>;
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

const letterOf = (application: number) => `/api/training/letters/${application}`;
export const putLetterPart = (application: number, part: LetterPart, content: Content, revision: string | null, headers: Headers) =>
  request<SavedPart>('put', `${letterOf(application)}/${part}`, headers, { content, revision });
export const removeLetter = (application: number, headers: Headers) => request<{ deleted: true }>('delete', letterOf(application), headers);
const recommendationOf = (application: number) => `/api/training/recommendations/${application}`;
export const putRecommendationPart = (application: number, part: RecommendationPart, content: Content, revision: string | null, headers: Headers) =>
  request<SavedPart>('put', `${recommendationOf(application)}/${part}`, headers, { content, revision });
export const removeRecommendation = (application: number, headers: Headers) =>
  request<{ deleted: true }>('delete', recommendationOf(application), headers);
export const copyLetter = (application: number, from: number, headers: Headers) =>
  request<{ letter: Partial<Record<LetterPart, SavedPart>> }>('post', `${letterOf(application)}/copy`, headers, { from });

/** A step in the writing of a letter. */
export interface HistoryRow {
  id: number;
  section: LetterSection;
  kind: 'version' | 'ai_draft' | 'copied';
  text: string;
  answers: LetterAnswer[];
  draft: string | null;
  /** The names of the other letter's application. */
  copied_from: string | null;
  started_at: string;
  updated_at: string;
}
export const getLetterHistory = (application: number, headers: Headers) =>
  request<{ history: HistoryRow[] }>('get', `${letterOf(application)}/history`, headers).then(({ history }) => history);
export const removeLetterHistory = (application: number, headers: Headers) =>
  request<{ deleted: true }>('delete', `${letterOf(application)}/history`, headers);

/** One of the three. Contract: "Interview" in docs/decisions/0033-motivation-letter.md */
export interface LetterInterviewed {
  /** Null with a topic: the page asks its own question about it. */
  question: string | null;
  about: string | null;
  paragraph: string | null;
  fallback_reason: RephraseFailure | null;
}
export const interviewForLetter = (
  application: number,
  talk: { section: LetterSection; language: 'en' | 'ro'; ask_in: 'en' | 'ro'; answers: LetterAnswer[]; write: boolean },
  headers: Headers,
) => request<LetterInterviewed>('post', `${letterOf(application)}/interview`, headers, talk, INTERVIEW_TIMEOUT);
