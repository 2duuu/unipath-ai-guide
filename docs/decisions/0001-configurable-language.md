# 0001: Configurable interface language (English / Romanian)

- Status: accepted
- Date: 2026-12-22
- Requested by: product owner ("make languages configurable, so we can switch between English/Romanian easily from the website")

## Context

The website was translated to English, with all copy in `frontend/src/i18n/en.ts`.
CLAUDE.md required English for the entire website. The product owner then asked
for Romanian as a selectable language. This supersedes the English-only rule;
CLAUDE.md was updated in the same change.

## Decision

- English stays the default. Romanian is offered through a switcher in the navbar
  (desktop and mobile menu), shown as `EN | RO` buttons, each named in its own
  language ("English", "Română") for screen readers.
- Copy lives in `src/i18n/en.ts` and `src/i18n/ro.ts`. `ro.ts` is typed as
  `Copy = typeof en`, and `src/i18n/i18n.test.tsx` checks that both have the same
  keys, list lengths and non-empty strings, and that Romanian strings are translated.
- `src/i18n/index.ts` is a small external store: `useCopy()` / `useLanguage()` in
  components, `getCopy()` in plain modules (PDF report, quiz auto-save), and
  `setLanguage()`. Changing language re-renders the interface without a reload,
  updates `<html lang>` and the document title, and formats dates and numbers with
  `en-GB` or `ro-RO`.
- The choice is stored in `localStorage` under `unihub.language` and nothing
  else. It is never put in URLs, analytics or logs; storage errors fall back to
  memory. Routes are the same in both languages.
- Package names (Choose Confidently, Decision & Clarity, ...) are product names and
  stay the same in both languages. Official institution names are never translated.
- `src/i18n/no-hardcoded-copy.test.ts` parses every component and fails on visible
  text not taken from the dictionaries, so new strings cannot bypass translation.
  `src/i18n/english.test.ts` still fails on Romanian text anywhere except `ro.ts`.

## Consequences and limitations

- Text produced by the backend is not translated yet: quiz questions and answer
  options (`backend/app/quiz/initial.py`, `extended.py`), match explanations, the
  university catalog descriptions, and API error messages. In Romanian mode these
  still appear in English. Translating them needs a backend change (for example a
  `lang` parameter or translated question records) owned by the backend agent.
- jsPDF's built-in font cannot draw ă, ș and ț, so the PDF report is written without
  diacritics. Embedding a Unicode font would fix this.
- Adding a language means adding a dictionary that satisfies `Copy` and listing it in
  `dictionaries`; the switcher picks it up automatically.
