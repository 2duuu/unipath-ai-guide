# 0013: Program comparison and exports

Status: accepted by the owner on 2026-12-23. Contract: `docs/contracts.md`.

## Decision

1. **Comparison is free and needs no account.** It appears on the full quiz's results, because
   only the full quiz ranks programs. Up to 3 programs, keyed by `program_id`, in memory only.
2. **Component points come from the engine.** `RefinedMatchingEngine` reports the nine parts it
   adds up (0011). Scores and order do not change.
3. **A score part without real input is not a strength or a weakness.** It is marked `neutral` or
   `not_scored`, with the reason.
4. **Grades are never a strong or weak point,** because that would read as an admission chance.
   Safety, target and reach labels, acceptance rates, GPA averages, ranks and strength ratings
   are left out of the comparison and the exports. The part of the score is still shown.
5. **Unsourced catalog values are labelled "Not verified".** Time-sensitive ones (tuition,
   accommodation cost) are "Unknown" until the catalog records a source, date and academic year.
   Program tuition is therefore also "Unknown" on the results page.
6. **Research or applied university type is "Unknown".** There is no data and no agreed criteria
   for an editorial label.
7. **Exports need `comparison_export`,** included in Decision & Clarity and every higher package.
   The server checks it and only then returns the export data.
8. **One signed snapshot.** The full quiz response includes the complete ranked result as a signed
   token. Exports send it back in the request body, so a file always matches what the student saw,
   even if the catalog changes. Nothing new is stored.
9. **The browser builds the files,** so all text stays in `en.ts` and `ro.ts`.

## Libraries

| Need | Choice | Why |
| --- | --- | --- |
| Charts | none | Labelled HTML bars are enough, and are readable without the drawing |
| PDF | `jspdf` (already used) with an embedded font | The built-in font cannot draw ă, ș and ț |
| Excel | `write-excel-file`, pinned to exactly 4.1.0 | MIT, one small dependency (`fflate`), works in the browser. `exceljs` has had no stable release since 2023; the npm version of `xlsx` is no longer maintained there |
| Reading PDFs in tests | `pdfjs-dist` (development only) | Checks the text that a reader sees |

Do not take `write-excel-file` 4.1.2 or later without review: those releases, published in quick
succession from 2026-12-05, add the dependency `archiver-node`, which the browser does not need.

Both file libraries and the font load only when a student exports.

## Consequences and limitations

- The snapshot is signed, not encrypted: a technical user could read the complete list in it, or
  build a file from what is free on screen. The server refuses the export itself. Accepted, since
  the facts are not secret.
- Any signed-in user can claim a package for free until payments exist, so this is not yet a real
  paywall.
- Programs over the student's budget are filtered out before scoring, and the quiz asks for a
  region, not a city. So "above your budget" and "far from your preferred city" do not occur.
- Getting a package opens a new tab, because results live only in the page's memory. Signing in
  first did the same, but results were then lost for students who created an account there. It now
  stays in the same tab, saves the quiz to the account and returns to the results.
