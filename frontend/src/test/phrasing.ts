/** The texts of the phrasing help, with the shape that docs/decisions/0030-phrasing-help-in-the-cv.md fixes. */
import { expect } from "vitest";
import { dictionaries, type Language } from "@/i18n";

export interface Help { ways: string[]; before: string; after: string; verbs: string[] }
export interface Phrasing {
  tabs: { question: string; ways: string; example: string }; label: string; topic: (name: string) => string; topics: Record<string, string>;
  waysHint: string; before: string; after: string; questions: Record<string, string[]>; help: Record<string, Help>; why: Record<string, string>;
  ideas: { title: string; count: (n: number, total: number) => string; show: string; next: string; none: string; words: string; advice: Record<string, string> };
}
export function phrasingOf(language: Language): Phrasing {
  const { phrasing } = dictionaries[language].training.cv as unknown as { phrasing?: Phrasing };
  expect(phrasing, `training.cv.phrasing in ${language}.ts`).toBeDefined();
  return phrasing!;
}
