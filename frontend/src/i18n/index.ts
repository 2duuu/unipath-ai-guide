/**
 * Interface language: English (default) or Romanian.
 *
 * The choice is kept in a tiny external store so that React components
 * (useCopy / useLanguage) and plain modules (getCopy) read the same value.
 * It is remembered in localStorage only; it never goes into URLs, and
 * nothing else about the visitor is stored. Storage errors (private mode,
 * blocked storage) are ignored and the site keeps working in memory.
 */
import { useSyncExternalStore } from "react";
import { en } from "./en";
import { ro } from "./ro";

export type Copy = typeof en;
export const dictionaries = { en, ro } satisfies Record<string, Copy>;
export type Language = keyof typeof dictionaries;
export const LANGUAGES = Object.keys(dictionaries) as Language[];
export const DEFAULT_LANGUAGE: Language = "en";
export const LANGUAGE_STORAGE_KEY = "unihub.language";

const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && (LANGUAGES as string[]).includes(value);

let current: Language = DEFAULT_LANGUAGE;
const listeners = new Set<() => void>();

function applyToDocument(language: Language) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = language;
  document.title = dictionaries[language].meta.title;
}

/** Restore the remembered language (or English). Call once at startup. */
export function initLanguage(): Language {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Storage unavailable: fall back to the default language.
  }
  current = isLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  applyToDocument(current);
  return current;
}

export function getLanguage(): Language {
  return current;
}

/** Switch language; unsupported values are ignored. */
export function setLanguage(language: string): void {
  if (!isLanguage(language) || language === current) return;
  current = language;
  applyToDocument(language);
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage unavailable: the choice lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Copy for the current language, for code outside React components. */
export function getCopy(): Copy {
  return dictionaries[current];
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, getLanguage, getLanguage);
}

/** Copy for the current language; re-renders when the language changes. */
export function useCopy(): Copy {
  return dictionaries[useLanguage()];
}
