# API contracts


Quiz version 2 (questions, answers, program data, scoring and responses) has its own contract:
[`docs/decisions/0017-quiz-v2-questions-and-scoring.md`](decisions/0017-quiz-v2-questions-and-scoring.md).

## Explain my results (schema version 1)

Explains one saved quiz result. It never changes scores, ranking or eligibility.
Rationale: `docs/decisions/0005-llm-strategy.md`. Free for every signed-in student, and the response for quiz version 2: [0028](decisions/0028-free-explanations.md).

### Request

`POST /api/llm/explain-results`, with `Authorization: Bearer <access token>`

```json
{ "quiz_result_id": 12 }
```

Unknown body fields are rejected (422), so a client cannot send its own scores.

### Status codes

| Status | When | Body |
| --- | --- | --- |
| 200 | An explanation was produced, by either method | below |
| 401 | Missing or invalid access token | `{"detail": "..."}` |
| 404 | The result does not exist **or belongs to someone else** (same body) | `{"detail": "Quiz result not found"}` |
| 409 | The result is from a quiz version that has no explanation, or that is no longer available (`docs/decisions/0016-quiz-versions.md`), or its saved answers are missing or no longer accepted (version 2) | `{"detail": "This result cannot be explained"}` |
| 422 | Invalid body, including an ID below 1 or above 2^63 - 1 | FastAPI validation error |

Order of checks: 401, 422, 404, 409. Provider problems and an exhausted budget are not
errors: they return 200 with a deterministic explanation and a `fallback_reason`.

### Response

```json
{
  "schema_version": "1",
  "quiz_result_id": 12,
  "method": "deterministic",
  "fallback_reason": "disabled",
  "summary": { "text": "...", "evidence_ids": ["uni.3.score.total"] },
  "universities": [
    {
      "rank": 1,
      "university_id": 3,
      "university_name": "...",
      "reasons": [{ "text": "...", "evidence_ids": ["uni.3.score.budget"] }],
      "tradeoffs": [{ "text": "...", "evidence_ids": ["uni.3.score.location"] }],
      "missing_data": ["..."]
    }
  ],
  "evidence": [
    {
      "id": "uni.3.fact.tuition_annual_eur",
      "label": "Annual tuition (EUR)",
      "value": "1000",
      "source": null,
      "retrieved_at": null,
      "verified": false
    }
  ]
}
```

- `method`: `"llm"` or `"deterministic"`.
- `fallback_reason`: `null` when `method` is `"llm"`; otherwise one of
  - `disabled`: the feature is off or not fully configured;
  - `budget_exceeded`: the monthly token budget would be exceeded; no provider call was made;
  - `provider_unavailable`: timeout, connection error or error response after retries;
  - `invalid_output`: the model's answer failed validation;
  - `insufficient_evidence`: the saved result has no university that is still in the catalog.
- `evidence` lists everything available, not only cited items.
- `universities` keeps the **saved** order; `rank` starts at 1. A university no longer in
  the catalog stays in place with `university_id: null`, no reasons or tradeoffs, and a
  `missing_data` note.
- Deterministic statements describe only what the score measured. For career focus the engine
  matches keywords in the university's description and, for some answers, its name, so the text says exactly that
  and never that the university suits the student's career goals.
- `missing_data` is always written by the backend, never by the model.
- Every `evidence_ids` entry exists in `evidence`. Every reason and tradeoff cites at least one.

### Evidence

Evidence is built server-side from the saved answers and the catalog.

| ID | Value |
| --- | --- |
| `profile.<field>` | A quiz answer, after validation against the known option IDs. Fields: `fields_of_interest`, `career_focus`, `academic_level`, `budget_level`, `location_preference`, `language_preference` |
| `uni.<id>.score.<component>` | Points out of the maximum, e.g. `"20 / 20"`. Components and maxima: `academic` 30, `fields` 30, `budget` 20, `career` 10, `location` 10, and `total` 100 |
| `uni.<id>.fact.<name>` | A catalog value: `city`, `tuition_annual_eur`, `languages_offered`, `avg_gpa` |

- Component points come from the production scoring functions in `MatchingEngine`;
  the components sum to the score the engine returns.
- A missing value is the string `"unknown"`, never `0` or empty. Unanswered or
  unrecognised quiz answers are also `"unknown"`.
- Missing catalog facts and unanswered questions each produce a `missing_data` note that
  explains a neutral or default score was used where that applies.
- Catalog facts have no recorded source yet, so `source` and `retrieved_at` are `null` and
  `verified` is `false`.
- Never included: name, email, user ID, age, free text, `acceptance_rate`, the
  safety/target/reach label and the university description.

### Model output (internal)

The model returns JSON only: `summary`, and `universities` with `university_id`, `reasons`
and `tradeoffs`, in the shapes above. It is rejected (`invalid_output`) if:

- it is not valid JSON, or has missing or extra fields;
- the university IDs or their order differ from the backend's;
- a cited ID does not exist, or a statement about one university cites another's evidence;
- a statement contains a number that its cited evidence does not contain (numbers inside the
  official university name are allowed);
- it contains admission-prediction or guarantee wording, HTML, a link, or any domain name or
  email address. This includes contractions ("you'll be admitted"), "you'll get in",
  "going to be admitted", "sure to be admitted", "admission is assured", "your place is
  secured" and "we promise you a place";
- it contains a number written as a word from "eleven" up, or "hundred", "thousand" or
  "million". Smaller words such as "one" are allowed because they are common in normal text;
- it contains an invisible formatting character or a letter that is not Latin.

These checks cannot catch every unsupported claim: one without a number, such as "tuition is
free here", can pass. Measure this with an evaluation set before enabling a provider.

### Token budget

Usage is recorded per user and calendar month (UTC), without prompts or answers. Before a
call, the backend adds an estimate of the prompt and the maximum output tokens to the
month's usage. If the sum is above the package's limit, no call is made. Every provider
response that reports usage is counted, including rejected ones and ones without usable text.
Missing, null, negative or non-integer token counts count as 0. If usage cannot be stored,
the error is logged and the student still gets the explanation. A response without usage
counts as 0, so use a provider that reports it. A package without a configured limit has 0.

### Backend interfaces (`backend/app/llm/`)

These names are fixed so tests can be written before the code.

- `provider.py`
  - `LLMRequest(system: str, user: str, max_output_tokens: int)`. Evidence appears only in
    `user`, as JSON; `system` holds instructions only.
  - `LLMResult(text: str, input_tokens: int, output_tokens: int)`
  - `ProviderError(Exception)`, `ProviderTimeout(ProviderError)`
  - `LLMProvider` protocol: `generate(request) -> LLMResult`; one attempt, stateless.
  - `FakeProvider(replies)`: `replies` is a list used in order, the last one repeating. Each
    is a string, an `LLMResult`, an exception to raise, or a function of the request that
    returns a string. `.requests` lists the requests received. A string reply counts as 100
    input and 50 output tokens.
  - `OpenAICompatibleProvider(settings, client=None)`: `client` is an optional
    `httpx.Client`. Posts to `{base_url}/chat/completions`. A successful response that is a
    JSON object but has no text (for example `content: null`) is an `LLMResult` with empty
    `text`, so its usage counts and validation rejects it. A body that is not a JSON object
    is a `ProviderError`. `timeout_seconds` limits each network step, and reading stops with
    `ProviderTimeout` once that long has passed since the request started.
- `config.py`
  - `LLMSettings` (Pydantic model) with `enabled`, `base_url`, `model`, `api_key`,
    `timeout_seconds` (10), `max_output_tokens` (1200), `max_retries` (1),
    Base URL, model and key are all required; use a placeholder key for a keyless server.
    `monthly_token_limits: dict[str, int]` keyed by package tier.
  - `get_llm_settings()`: reads the environment; a FastAPI dependency. Any invalid value,
    including an infinite timeout or a base URL that is not `http(s)://…`, disables the feature.
  - Variables: `LLM_ENABLED`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`,
    `LLM_TIMEOUT_SECONDS`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_MAX_RETRIES`,
    `LLM_MONTHLY_TOKENS_<TIER>` (for example `LLM_MONTHLY_TOKENS_APPLICATION_PREP`), and
    `LLM_BACKUPS`, a list of more services (`docs/decisions/0035-switching-between-ai-services.md`).
- `service.py`
  - `get_llm_provider(settings)`: a FastAPI dependency; `None` when disabled or incomplete,
    a `SwitchingProvider` when there are backups.
    Tests replace both dependencies with `app.dependency_overrides`.
  - Retries up to `max_retries` on `ProviderError`, never on invalid output. With backups each
    service is asked at most once instead.
- `switching.py`
  - `SwitchingProvider(settings, client=None)`: asks the services of the settings in order and
    remembers in `LLMPauseDB` (table `llm_pauses`) which ones to leave alone, and until when.
- `app.db.database.LLMUsageDB` (table `llm_usage`): `student_profile_id`, `month`
  (`"YYYY-MM"`), `task` (`"explain_results"`), `input_tokens`, `output_tokens`, `created_at`.

### Frontend interfaces

- `src/services/llm.ts`: `explainResults(quizResultId: number): Promise<ExplainResultsResponse>`.
  Uses the saved access token; throws `Error` with a student-friendly message.
- `src/components/llm/ExplanationPanel.tsx`: `<ExplanationPanel quizResultId={12} />`,
  a named export. `Account.tsx` renders it under each saved result, for every package.
- All visible text is in `src/i18n/en.ts` and `ro.ts` under `explanation`; the strings below
  are the English ones. Text generated by the backend (summary, reasons, tradeoffs, notes,
  labels) is English in both languages for now, like explanations on saved results.

| State | Behavior |
| --- | --- |
| Idle | Button "Explain these results"; nothing is requested until it is pressed |
| Loading | Button disabled; a `role="status"` region says "Preparing your explanation…" |
| Loaded | Focus moves to the "Why these universities" heading. Shows the summary, universities in order, "Why it fits", "Tradeoffs", "Missing information", and the evidence |
| Evidence | Under "What this is based on", grouped under a heading per source: "Your answers" for `profile.*`, then one group per catalog university, headed by its name, in ranking order. Only catalog facts (`uni.<id>.fact.*`) carry a "Not verified" label; answers and scores do not. Option IDs in answers are shown with spaces, for example "english only" |
| Method label | `llm`: "Written by AI from your quiz results". `deterministic`: "Generated from your match scores, without AI" |
| Fallback notice | `budget_exceeded`: "You have used this month's AI explanations." `provider_unavailable` and `invalid_output`: "The AI explanation is unavailable right now." No notice for `disabled` or `insufficient_evidence` |
| Always | "These are preference matches, not predictions of admission." |
| Error | `role="alert"` with a message and a "Try again" button; after a 409 no button, and the message gets the focus |

## Program comparison and exports (schema version 1)

Rationale: `docs/decisions/0013-program-comparison.md`.

Quiz version 2 returns schema version 2: `docs/decisions/0019-quiz-v2-comparison.md`.

### Full quiz response

`POST /api/submit/extended` keeps its fields and adds the ones below. The request is unchanged.

```json
{
  "profile_id": 5,
  "match_type": "program",
  "matches": ["the 10 best programs, as before, except that tuition_annual is null"],
  "comparison": {
    "schema_version": "1",
    "scoring_version": "full-quiz-3",
    "total": 21,
    "programs": ["one ComparisonProgram per entry in matches, same order"]
  },
  "snapshot": "<encrypted text>"
}
```

- `total` counts every program that matched, not only the 10 returned.
- `tuition_annual` is `null` in every program match, because no tuition has a recorded source.
- `matches` empty: `total` 0, `programs` `[]`, and `snapshot` still present.
- `snapshot` is encrypted, so only the server can read it. It lasts 24 hours and holds all `total` programs with all points.
  It holds no answers, profile ID or account ID. It never works as an access or quiz profile
  token, and those never work as a snapshot.
- Every student gets all points, signed in or not ([decision 0040](decisions/0040-two-packages.md)).

### ComparisonProgram

```json
{
  "rank": 2,
  "program_id": 14,
  "program_name": "Computer Science",
  "university_id": 30,
  "university_name": "...",
  "field": "stem",
  "match_score": 71.4,
  "components": [{ "id": "field", "points": 20.0, "max_points": 25, "status": "scored", "note": null }],
  "strengths": [{ "code": "field_interest", "params": { "field": "stem" } }],
  "weaknesses": [{ "code": "location_mismatch", "params": {} }],
  "facts": {
    "city": { "value": "Iasi", "status": "not_verified", "source_url": null, "retrieved_at": null, "academic_year": null }
  },
  "official_url": "https://..."
}
```

- `rank` is the position among all matched programs, from 1, in the order of the results.
- `match_score` equals the one in `matches`; the unrounded component `points` sum to it.
- `official_url` is the university's website from the catalog, or `null` if missing or not
  `http(s)`.

**Components**, always all nine, in this order (maximum points): `field` 25, `academic` 18,
`courses` 16, `study_preferences` 15, `budget` 6, `learning_style` 6, `interdisciplinary` 5,
`international` 5, `location` 4.

`status` is `scored`, `neutral` (the engine's middle value was used) or `not_scored` (0 points
because the question does not apply). `note` says why, or what to be careful about:

| Component | Case | `status` | `note` |
| --- | --- | --- | --- |
| `field` | no field chosen and no specialization | `neutral` | `no_answer` |
| `academic` | the student has no grades answer | `not_scored` | `no_answer` |
| | the program has no average | `neutral` | `no_data` |
| | otherwise | `scored` | `unverified_figure` |
| `courses` | the program has no courses | `neutral` | `no_data` |
| | none of its courses was rated | `neutral` | `no_answer` |
| `study_preferences` | none of career focus, class size (other than "no preference") and theory/practice balance answered, nor a teaching format that the program has data for | `neutral` | `no_answer` |
| | otherwise | `scored` | `partly_estimated` (class size is estimated and teaching format is missing) |
| `budget` | no budget limit, or not answered | `not_scored` | `no_budget_limit` |
| | otherwise | `scored` | `unverified_figure` |
| `learning_style` | not answered | `neutral` | `no_answer` |
| | the program has no stored balance | `neutral` | `no_data` |
| `interdisciplinary` | not answered, or no interdisciplinary interest | `neutral` | `no_answer` |
| `international` | the program has no stored value | `neutral` | `no_data` |
| | not answered, or "maybe" or "undecided" | `neutral` | `no_answer` |
| `location` | "no preference" | `scored` | `null` |
| | not answered | `neutral` | `no_answer` |
| | the university has no country | `neutral` | `no_data` |

Every other case is `scored` with `note: null`. When both an answer and data are missing, the note
is `no_answer`, except for `courses` and `international`, where it is `no_data`.

**Strengths and weaknesses** come only from `scored` components, in this order. `academic` and
`budget` never produce one.

| Code | Kind | When | `params` |
| --- | --- | --- | --- |
| `field_interest` | strength | the program's field is one the student chose | `field` |
| `course_interest` | strength | at least one of its courses was rated "high" | `count` of those |
| `course_low_interest` | weakness | courses were rated, none "high" or "medium" | |
| `study_preferences` | strength | more than 70% of the points | |
| `study_style` | strength | learning style fits fully | `style` |
| `study_style_mismatch` | weakness | learning style scores 0 | |
| `interdisciplinary` | strength | more than 80% of the points | |
| `interdisciplinary_mismatch` | weakness | at most 20% of the points | |
| `international` | strength | more than 80% of the points | |
| `international_mismatch` | weakness | less than 40% of the points | |
| `location` | strength | full points, and the answer is not "no preference" | `location` |
| `location_mismatch` | weakness | 0 points | |

**Facts**, always all ten keys: `city`, `degree_level`, `duration_years`, `teaching_language`,
`tuition_annual_eur`, `accommodation_monthly_eur`, `faculty`, `ownership` (`public` or `private`),
`university_type` (research or applied), `theory_practice_balance`.

- Blank text, 0, and an ownership other than public or private count as missing.
- `status` is `not_verified` or `unknown`; `verified` is reserved for facts with a recorded source.
- `unknown` always has `value: null`. A missing value is never `0` or empty.
- `tuition_annual_eur`, `accommodation_monthly_eur`, `faculty` and `university_type` are always
  `unknown` for now. `degree_level` is lower case.

### Export

`POST /api/exports/comparison`, with `Authorization: Bearer <access token>`

```json
{ "format": "pdf", "snapshot": "<encrypted text>", "program_ids": [14, 3] }
```

- `format` is `"pdf"` or `"xlsx"`. For `pdf`, `program_ids` is required: 1 to 50 different IDs.
  For `xlsx` it must be absent or `null`, because the file always holds every matched program.
- Unknown fields are rejected, and `snapshot` has 1 to 1,000,000 characters.

| Status | When | Body |
| --- | --- | --- |
| 200 | Allowed | below |
| 401 | Missing or invalid access token, or the account is gone | `{"detail": "..."}` |
| 422 | Invalid body | FastAPI validation error |
| 403 | A PDF of more than 2 programs, without a package ([0040](decisions/0040-two-packages.md)) | `{"detail": "Your package does not include this many programs"}` |
| 400 | The snapshot is malformed, expired, changed or of another type | `{"detail": "These results are invalid or have expired"}` |
| 404 | A `program_ids` entry is not in the snapshot | `{"detail": "Program not found in these results"}` |
| 409 | Without a package: a PDF of 2 programs that were not compared yet, and none of the 5 comparisons is left. Otherwise it counts as one ([0040](decisions/0040-two-packages.md)) | `{"detail": "There are no comparisons left"}` |

Checks run in that order. 200, 400, 403, 404 and 409 have `Cache-Control: no-store`. The body, and so the
snapshot, is never logged.

```json
{ "schema_version": "1", "scoring_version": "full-quiz-3", "format": "pdf", "total": 21, "programs": [] }
```

`programs` holds ComparisonProgram entries by rank: the chosen ones for `pdf`, all for `xlsx`.

### Frontend interfaces

- `src/types/quiz.ts`: `ComparisonProgram`, `ComparisonData`, `ComparisonExport` (the export
  response). `ProgramMatch.tuition_annual` is `number | null`.
- `src/services/exports.ts`: `requestComparisonExport({ format, snapshot, program_ids? })` posts with the saved access token
  and returns a `ComparisonExport`. It throws `ApiError` with the HTTP status (401 without a request
  when there is no saved token).
- `src/lib/comparison/excel.ts`: `createExcelBlob(data: ComparisonExport): Promise<Blob>`.
- `src/lib/comparison/pdf.ts`: `createPdfBlob(data: ComparisonExport): Promise<Blob>`.
  Both use the current interface language. Neither draws anything that is not in `data`.
- `src/components/comparison/ProgramComparison.tsx`: the section on the full quiz's results.
- All text is under `comparison` in `en.ts` and `ro.ts`. The strings below are the contract; in
  Romanian the same elements have Romanian text.

### Comparison on the results page

| Element | English | Romanian |
| --- | --- | --- |
| Section (`region`) heading | Compare programs | Compară programe |
| Button on each program card | Add to comparison: {program}, {university} | Adaugă la comparație: {program}, {university} |
| The same button once added | Remove from comparison: {program}, {university} | Elimină din comparație: {program}, {university} |
| Empty state | You have not added any programs yet. | Nu ai adăugat încă niciun program. |
| Score label | Preference match index | Indice de potrivire cu preferințele |
| Always | It is not an admission chance. | Nu este o șansă de admitere. |
| Unknown value | Unknown | Necunoscut |
| Unverified value | Not verified | Neverificat |
| Ranking | {rank} of {total} | {rank} din {total} |
| Limit message (`alert`) | You can compare up to {2, or 3 with a package} programs. | Poți compara cel mult {2, sau 3 cu un pachet} programe. |
| Replace button in it | Replace {program}, {university} | Înlocuiește {program}, {university} |
| Close button in it | Keep my selection | Păstrează selecția |
| Edit | Edit answers | Modifică răspunsurile |
| Reset | Start over | Ia-o de la capăt |
| PDF button | Download PDF | Descarcă PDF |
| Excel button | Download Excel | Descarcă Excel |

- The section holds one `article` per selected program, named by the program, in the order added.
  Each has its own remove button with the same name as the one on the card.
- Adding a fourth program changes nothing and shows the limit message, which takes focus. A replace
  button swaps that program for the fourth in the same position.
- Additions and removals are announced in a `role="status"` element. After a removal inside the
  section, focus moves to the section heading.
- **Breakdown:** a list with all nine components. Each item has its name, points and maximum as
  text, for example "20.0 / 25", or "Not scored"; the bar is decorative (`aria-hidden`). Notes are
  text.
- **Facts:** all ten, unknown ones shown as "Unknown", with the university website link when there
  is one.
- **Closeness:** the whole-number distance to the best match in words: "The best match",
  "Less than 1 point below the best match", "About {n} points below the best match"
  ("About 1 point"). {n} is the difference rounded to the nearest whole number. A lower-ranked
  program with the same index counts as less than 1 point below.
- On narrow screens the articles are in a horizontally scrollable, keyboard-focusable group; the
  page itself does not scroll sideways.
- **Edit answers** opens the full quiz again with its answers kept. After submitting, selected
  programs that are still among the results stay, with new values; the others are removed, and the
  status says so. If the quiz session has expired, the existing message appears.
- **Start over**, on both results pages, clears answers, results, selection, snapshot, and the
  quiz's own `localStorage` entries (`quizStarted`, `quizProgress`). Sign-in and
  language stay. A reload shows an empty quiz.
- Selection and snapshot are never written to storage, and answers only when the student chooses to
  save or sign in for downloads. None of them goes into URLs.

### Exports on the results page

- The PDF has a checkbox per shown program (group "Programs in the PDF" / "Programe în PDF"), named
  "{program}, {university}". Selected programs start checked and more than 3 can be. With none
  checked, "Download PDF" is disabled.
- Signed out: pressing a button makes no request and shows an `alert` with a "Sign in" / "Autentifică-te"
  link and the text "Your quiz will be saved to your account, and you will come back to these
  results." / "Testul tău va fi salvat în cont, iar apoi te vei întoarce la aceste rezultate."
  401 shows the same. The link opens in the same tab (see "Signing in from the results"). 400 says that the results have expired. Other errors say to try again.
- While a file is prepared both buttons are disabled and a `status` says so.
- File names hold no personal data: `UniHub_comparison_{date}.pdf` and `UniHub_programs_{date}.xlsx`
  in English, `UniHub_comparatie_{date}.pdf` and `UniHub_programe_{date}.xlsx` in Romanian.
  The date is `YYYY-MM-DD`.

### Signing in from the results

Results must survive signing in or creating an account.

- **"Sign in" under the downloads** opens `/login` in the same tab. After login, or signup through
  the link on the login page, the student returns to `/compare` with the same comparison.
- **Any other way out** of a results page while signed out, such as "Log in" in the page header, also
  keeps the results: after login or signup the student returns to `/quiz`, with focus on the page
  heading. Going back to `/quiz` without signing in shows the results too.
- Either way the quiz is saved to the account: see "Every quiz is saved".
- Without results to return to, login and signup go to the home page.
- The quiz results stay in the page's memory: never in storage, URLs or logs. A reload drops them.
  "Start over" and signing out clear them, so the next person on a shared computer does not get them.

### Excel file

Sheet 1, "Programs" / "Programe": a header row, then one row per program by rank. Columns:

| English | Romanian | Content |
| --- | --- | --- |
| Rank | Loc | number |
| Program | Program | the name; for the best match also a second line, see "Best match" |
| Preference match index (0-100) | Indice de potrivire (0-100) | whole number |
| University | Universitate | |
| Faculty | Facultate | fact |
| City | Oraș | fact |
| Degree | Nivel | fact, translated |
| Duration (years) | Durată (ani) | fact, number |
| Teaching language | Limba de predare | fact, translated when known |
| Tuition per year (EUR) | Taxă pe an (EUR) | fact |
| Accommodation per month (EUR) | Cazare pe lună (EUR) | fact |
| University type (research or applied) | Tip universitate (cercetare sau aplicată) | fact |
| Public or private | Publică sau privată | fact, translated |
| the nine component names with "(max {n})" | the same | number with one decimal, or "Not scored" / "Nepunctat" |
| Strong points | Puncte tari | one per line, each starting with "• "; "None" / "Niciunul" if empty |
| Weak points | Puncte slabe | the same |
| Read with care | De citit cu atenție | every component with a note, together by reason: one line per reason, "• {reason}: {component}, {component}"; "None" / "Niciunul" if there is none |
| University website | Site-ul universității | web address as text, or Unknown |

Reasons in "Read with care", in this order: Middle value, no answer from you; Middle value, no data; No
budget limit set; Unverified figure; Partly estimated / Valoare de mijloc, fără răspunsul tău; Valoare de
mijloc, fără date; Fără limită de buget; Cifră neverificată; Estimat parțial.

Component names: Fields of interest, Grades, Course interest, Study preferences, Budget, Learning
style, Interdisciplinary interests, International plans, Location / Domenii de interes, Note,
Interes pentru cursuri, Preferințe de studiu, Buget, Stil de învățare, Interese interdisciplinare,
Planuri internaționale, Locație.

Sheet 2, "Facts and sources" / "Date și surse": one row per program and fact, with Rank, Program,
University, Fact, Value, Status, Academic year, Retrieved on, Source / Loc, Program, Universitate,
Informație, Valoare, Stare, An universitar, Data preluării, Sursă. Missing ones are "Unknown".

Sheet 3, "About this file" / "Despre acest fișier": what the index means, that it is not an admission
chance, and that unknown values are unknown, not zero or free.

Look (COMPARE-5, approved by the owner on 2026-12-24). Sheets, columns, values and their order are as above:

- Every sheet starts with one extra row above its header: the UniHub logo as a picture with the
  alternative text "UniHub", and the title "Program comparison" / "Comparație de programe" as text.
  The header is row 2 and the data start in row 3. Rows 1 and 2 stay visible while scrolling, on
  sheet 1 also the first three columns, so the name and the index stay beside the facts.
- Header cells are in the logo's blue family: dark blue for facts and texts, a lighter blue for the
  index and its score parts.
- Rows are white and very light blue in turn: per program on sheet 1, per program's group of facts on
  sheet 2. Score cells have no colours of their own (the owner did not like shades by score).
- The index is bold blue text. Parts with status `neutral` are grey text, because the middle value
  says nothing about the match.
- "Unknown", "Not scored" and "None" are grey italic text everywhere.
- In sheet 2, the status "Verified" is green and "Not verified" is amber.
- Every sheet prints on landscape A4, with rows 1 and 2 on each page and, on sheet 1, also the first
  three columns.
- Excel must open the file without a repair message: each sheet's XML follows the order of the
  file format, with no element twice.
- Colour never replaces text or numbers, and text has a contrast of at least 4.5:1 with its cell.
  There is no red: a low score is not a mistake.
- Sheet 3 also explains the grey numbers, the grey italic text, and green and amber.
- No formulas, and nothing loaded from the web.

Best match (COMPARE-7, asked for by the owner on 2026-12-24):

- `createExcelBlob(data, selected?: number[])`; `selected` holds the program IDs in the comparison.
- Exactly one program on sheet 1 is highlighted: with two or more of the selected programs in the
  file, the one of them with the best rank; otherwise the one with the best rank in the file. An empty
  file has none.
- Its program, index and university cells have a light gold background that no other data cell on
  sheet 1 has. Its other cells keep the stripes.
- The program cell has a second line, so that colour is not the only sign: "★ Best match of the
  programs you compared" / "★ Cea mai bună potrivire dintre programele comparate", or without two selected
  "★ Best match in your results" / "★ Cea mai bună potrivire din rezultatele tale". The index stays a number.
- Sheet 3 says that gold marks the best match, which is the highest index and not an admission chance.

Strong and weak point texts:

| Code | English | Romanian |
| --- | --- | --- |
| `field_interest` | Matches your interest in {field} | Se potrivește cu interesul tău pentru {field} |
| `course_interest` | You are very interested in {n} of its courses | Te interesează mult {n} dintre cursurile sale |
| `course_low_interest` | You showed little interest in its courses | Ai arătat puțin interes pentru cursurile sale |
| `study_preferences` | Matches most of your study and career preferences | Se potrivește cu majoritatea preferințelor tale de studiu și carieră |
| `study_style` | Matches your preference for {style} | Se potrivește cu preferința ta pentru {style} |
| `study_style_mismatch` | May not match how you like to study | S-ar putea să nu se potrivească cu felul în care preferi să studiezi |
| `interdisciplinary` | Matches your interdisciplinary interests | Se potrivește cu interesele tale interdisciplinare |
| `interdisciplinary_mismatch` | Little link to your interdisciplinary interests | Legătură slabă cu interesele tale interdisciplinare |
| `international` | Matches your international plans | Se potrivește cu planurile tale internaționale |
| `international_mismatch` | May not match your international plans | S-ar putea să nu se potrivească cu planurile tale internaționale |
| `location` | Matches your preferred region | Se află în regiunea preferată |
| `location_mismatch` | Outside your preferred region | În afara regiunii preferate |

### PDF file

For each chosen program, by rank: name, university, "{rank} of {total}", the index, the nine
components with points and maximum, strong and weak points, all ten facts with "Unknown" or
"Not verified", and the website. It also states that the index is not an admission chance and that
unknown values are unknown. Romanian text keeps its diacritics. It has as many pages as needed and
no text runs off a page.

Look (approved by the owner on 2026-12-24): the logo's blue for bars and lines, a dark blue bar with white
column titles on the first page. Middle values (`neutral`) have a striped grey bar and a grey number, so
they do not look like a match. Blue shapes may be on every page; the logo is only on the first.

## Comparison page (COMPARE-3)

Decision: `docs/decisions/0014-comparison-page.md`. This section replaces what "Comparison on the
results page", "Exports on the results page" and "Signing in from the results" say about *where*
things are. Everything else in those sections still holds: the content of a compared program, the
export buttons, their messages, and what is never stored.

### Results in memory

- Results (matches, answers, profile token, snapshot) and both selections live in the memory of the
  open site, signed in or not. `/quiz` shows the results again after a visit to any other page.
- Cleared by "Start over", signing out (which also clears the universities) and a reload. This
  replaces "used once". The comparison itself stays longer: see "Results that stay".
- Clicking the page header's link to the page that is already open scrolls to the top. It does not
  reload the site, so results and selections stay. The same holds for the mobile menu, which closes.
- For tests, `clearResults()` in `src/lib/keptResults.ts` clears everything.

### Results that stay (COMPARE-6)

Decision: `docs/decisions/0015-results-that-stay.md`. The student takes the full quiz once and can
compare the programs from it at any time. **What is kept** is the comparison only: `comparison` and
`snapshot` from the full quiz response. Never the answers, the profile token or free text.

**API**, all with `Authorization: Bearer <access token>` and `Cache-Control: no-store`. 401 as for exports.

| Request | Result |
| --- | --- |
| `PUT /api/quiz/latest-results`, body `{"snapshot": "<encrypted text>"}` | 200 `{"saved_at": "<ISO 8601, UTC, with Z>", "comparison"}`, the comparison as in `GET`. Replaces the account's earlier results. 400 `{"detail": "These results are invalid or have expired"}` for a bad snapshot, 422 for unknown fields or a snapshot outside 1 to 1,000,000 characters; neither changes what is saved |
| `GET /api/quiz/latest-results` | 200 `{"saved_at", "comparison", "snapshot"}`, or all three `null` if nothing is saved, or if the saved `schema_version` is not the current one |
| `DELETE /api/quiz/latest-results` | 200 `{"deleted": true}`, or `false` if there was nothing |

- One row per account. An account never sees or changes another account's row.
- `comparison` has the same shape and the same programs as the full quiz response, and `snapshot` is newly
  encrypted for 24 hours over the same results, so downloads work later too. Scores are not calculated
  again: they are what the student saw, also after the catalog changes.
- Snapshots, results and answers are never logged.

**In the browser**

- The open tab keeps the comparison in `sessionStorage` (key `comparisonResults`), so it survives a
  reload and is gone when the tab is closed. It is never in `localStorage`, URLs or router state. Unreadable
  or malformed content is ignored and removed.
- Signed in, results of a full quiz are saved to the account automatically with `PUT`, once.
- Results belong to the account that is signed in when the quiz is finished, also if saving them fails.
  Finished signed out, they belong to nobody until the next login or signup, and then to that account.
- After opening the site signed in, or after login or signup: results in the tab that belong to this
  account or to nobody are saved if they are not saved yet. Otherwise the account's results are loaded.
  Results of another account are dropped, never shown or saved. Until the sign-in is checked, neither tab
  shows results.
- Opening the site signed out, or with a sign-in that the server refuses, drops results of an account from the tab. The account keeps what was saved.
- A new full quiz that is finished while earlier results are being deleted is kept.
- `/compare` then works without taking the quiz, on any device. While the account is being asked, the
  Programs tab says "Loading your results…" / "Se încarcă rezultatele tale…" (`role="status"`) and does not ask for the quiz.
  If loading fails: an `alert` "We could not load your saved results." / "Nu am putut încărca rezultatele salvate." with
  "Try again" / "Încearcă din nou".
- "Back to your results" is only there while the quiz results themselves are in memory.
- A new quick quiz does not remove the comparison. A new full quiz replaces it.
- Sending feedback empties the quiz as before but keeps the comparison.
- "Start over" and "Delete these results" clear the tab and also the account's copy. If the server cannot
  delete it, an `alert` says "We could not delete the results saved in your account. Please try again." /
  "Nu am putut șterge rezultatele salvate în cont. Te rugăm să încerci din nou." and the results stay
  on `/compare`, so the student can try again.
- Signing out clears the tab, not the account. An answer from the server that arrives after signing out
  is ignored.

**Whose sign-in a tab uses** (COMPARE-9, asked for by the owner on 2026-12-24)

All open tabs share `localStorage`, but each tab shows one student. A tab's student is the one who signed in
in that tab, or whose sign-in was stored when the tab was opened or reloaded.

- Every request with a sign-in is sent as the tab's student, never as someone who signed in in another tab. This
  covers quizzes, results, exports, the account page, packages, invoices and generated explanations.
- The token for a request, from `access_token` in `localStorage`:

| Stored now | The tab sends |
| --- | --- |
| Token of the tab's student (same `user_id` in the token), also a newer one | The stored token |
| Token of someone else, or one that cannot be read | The token that the tab had |
| Nothing (signed out or expired in another tab) | No token: the request counts as signed out |

- Once a tab has noticed that nothing is stored, at a request or from the browser's `storage` event, it never sends
  its old token again. Only a newer token of the same student, or signing in in the tab, or a reload ends that.
  So signing out in one tab signs out the others too, also when someone else signs in right after.
- A tab that was opened signed out stays signed out until someone signs in in it or it is reloaded.
- Signing out removes the stored tokens only if they are the tab's student's. Someone else's sign-in in another tab stays.
- When `/api/auth/me` refuses a token (401), the stored tokens are removed only if the refused one is still stored.
- When the sign-in cannot be checked (the page is left, no connection, or any other error), the tokens stay stored.
  The tab counts as signed out until it is reloaded. An account's results in the tab are not shown until then, but
  they stay in `sessionStorage`, so results that are not saved yet are not lost.
- `user_id` is read from the token only to compare it. The server alone decides whether a token is valid.

**When the sign-in ends while the tab is open** (COMPARE-9): a 401, or no stored token any more.

- The results in the tab still belong to the same student, and so do those of a full quiz finished afterwards,
  until the tab is reloaded or someone signs in. Signing in as the same student saves what is not saved.
- `/compare` then shows the "Signed out" text of the table below for results that are not saved, also after another
  full quiz. Results that were saved before keep the "Saved" text, which is still true.
- "Delete these results" does not clear the tab, because the account's copy would come back. The results stay, and an
  `alert` says "Your sign-in has ended. Sign in again, then delete these results." / "Autentificarea ta a
  expirat. Autentifică-te din nou, apoi șterge aceste rezultate." with a link "Sign in" / "Autentifică-te" to
  `/login`. After signing in there, the student returns to `/compare` with focus on the `h1`. This applies
  whenever the deletion gets a 401. Other failures keep the text with "Please try again".
- "Start over" empties the quiz as before; the results stay on `/compare` with the same `alert`.

**Every quiz is saved** (owner's decisions of 2026-12-24)

- Every finished quiz, quick or full, is saved to the account's history automatically with
  `POST /api/quiz/save-attempt`: when the results arrive if the student is signed in, otherwise after
  login or signup, however the student got there. This is in addition to the comparison.
- There is no "Save" button any more, no message box, and no `?redirect=quiz-save`. `pendingQuizSave` is no
  longer written; a leftover one from an earlier visit is removed when the site opens.
- Signed out, a quick quiz followed by a full quiz are both saved after signing in, the quick one first.
- The request has `quiz_version`, the version of the quiz that gave the results (0016).
- Each finished quiz is saved once. Results sent again after "Edit answers" are a new quiz. An unfinished quiz
  is not saved. After a reload the answers are gone, so then only the comparison can still be saved.
- After login or signup the existing "Quiz saved!" message appears once, also for two quizzes. If saving
  fails, the existing warning appears and login still succeeds.
- The results say what happened, in a `role="status"` element:

| When | English | Romanian |
| --- | --- | --- |
| Saved | This quiz is saved in your account. | Acest test este salvat în contul tău. |
| Signed out | Sign in or create an account and this quiz is saved in it. | Autentifică-te sau creează un cont și acest test se salvează în el. |
| Saving failed | We could not save this quiz in your account. | Nu am putut salva acest test în contul tău. |

- Signed out, a link "Sign in" / "Autentifică-te" to `/login` follows the text. After a failure a button
  "Try again" / "Încearcă din nou" follows it; it saves only what is not saved yet. A 401 counts as signed out.
- "Start over" and "Delete these results" do not remove quizzes from the account's history; "Delete" there does.

**Deleting a saved quiz** (COMPARE-8, asked for by the owner on 2026-12-24)

- On the account page, each quiz under "Test history" and under "AI results" has a button "Delete" / "Șterge".
  Its accessible name is "Delete: {quiz type}, {date and time}" / "Șterge: {quiz type}, {date and time}", as on the card.
- It asks first with `window.confirm`: "Delete this quiz and its answers from your account? This cannot be undone." /
  "Ștergi acest test și răspunsurile lui din cont? Acțiunea nu poate fi anulată." For a full quiz it adds: "The
  programs saved for comparison stay. You can delete them on the Compare page." / "Programele salvate pentru
  comparație rămân. Le poți șterge pe pagina Compară."
- Afterwards the quiz is gone from both tabs and from "Quiz results", a `role="status"` element says "Quiz
  deleted." / "Testul a fost șters.", and the heading or tab of the list has focus. If it fails, the quiz stays and
  an `alert` says "We could not delete this quiz. Please try again." / "Nu am putut șterge acest test. Te rugăm să
  încerci din nou."
- `DELETE /api/quiz/attempts/{id}` and `DELETE /api/quiz/results/{id}`, with `Authorization: Bearer <access token>`:
  200 `{"deleted": true}`; 401 as elsewhere; 404 `{"detail": "Quiz not found"}` if it does not exist or belongs
  to another account, with the same answer for both. `Cache-Control: no-store`.
- A quick quiz taken while signed in is stored twice: as a result (for "AI results") and as an attempt.
  Deleting either also deletes the other: the row of the same account with quiz type `initial` and the
  same answers, the closest in time if there are several. Nothing else is deleted.

**What the student is told** about the comparison, on `/compare` (Programs tab, with results). The quiz's
results show only the text above:

| When | English | Romanian |
| --- | --- | --- |
| Saved in the account | Saved in your account on {date}, so you can compare anytime without taking the quiz again. | Salvate în contul tău pe {date}, ca să poți compara oricând fără să refaci testul. |
| Signed out, or the sign-in ended before they were saved | These results stay in this tab until you close it. Sign in and they are saved in your account. | Aceste rezultate rămân în această filă până o închizi. Autentifică-te și se salvează în contul tău. |
| Signed in, saving failed | We could not save these results in your account. They stay in this tab until you close it. | Nu am putut salva aceste rezultate în cont. Rămân în această filă până o închizi. |

On `/compare` a button "Delete these results" / "Șterge aceste rezultate" follows the text. It asks for confirmation
(`window.confirm`) first: "Delete these results? To compare programs again you would have to take the
quiz again." / "Ștergi aceste rezultate? Ca să compari din nou programe, ar trebui să refaci testul." Afterwards
the empty Programs tab is shown and the `h1` has focus.

On the first question of `/quiz`, with a comparison kept: "You already have results." / "Ai deja rezultate." and a
link "Compare programs" / "Compară programe" to `/compare`.

### On the quiz results

- The program cards keep their add and remove buttons, the limit message and the status.
- The comparison, its facts and the exports are no longer on this page. A link "Compare programs
  ({n} of 3)" / "Compară programe ({n} din 3)" opens `/compare`. It is always there on program
  results, also with none selected.

### `/compare`

| Element | English | Romanian |
| --- | --- | --- |
| Page heading (`h1`) | Compare | Compară |
| Tabs (`tablist`) | Programs, Universities | Programe, Universități |
| Programs tab without results | Take the full quiz to compare the programs that match you. | Fă testul complet ca să compari programele care ți se potrivesc. |
| Link in it, to `/quiz` | Go to the quiz | Mergi la test |
| Link to `/quiz` with results | Back to your results | Înapoi la rezultate |
| Empty slot | Add a program, Add a university | Adaugă un program, Adaugă o universitate |
| Swap a filled slot | Change: {name} | Schimbă: {name} |
| Empty it | Remove from comparison: {name} | Elimină din comparație: {name} |
| Picker (`dialog`) heading | Choose a program, Choose a university | Alege un program, Alege o universitate |
| Search field in it | Search by name | Caută după nume |
| Nothing found | Nothing matches your search. | Nimic nu se potrivește căutării. |

`{name}` is "{program}, {university}" or the university name.

- The tab is in the URL as `/compare?tab=universities`; nothing else is. Default: Programs.
- Each tab has a list (`Your selection` / `Selecția ta`) with exactly three slots, in the order
  added. Removing one moves the later ones up.
- An empty slot opens the picker. It lists what can be added, without what is already selected:
  the programs shown in the results by rank, or all universities by name. Search ignores case and
  diacritics and looks at program and university names. Choosing one fills or swaps that slot,
  closes the picker, and moves focus to that slot's "Change" button. Escape closes the picker and
  returns focus to the button that opened it.
- After a removal, focus moves to the first empty slot. Additions, swaps and removals are
  announced in a `role="status"` element.
- Below the slots: one `article` per selected item. On narrow screens they are in a scrollable,
  keyboard-focusable group. The Programs tab then has the exports.
- After login or signup from the downloads, the student returns to `/compare`, with focus on the
  `h1`. The quiz is saved as before. Leaving a results page any other way returns to `/quiz`.
  Without results, login from `/compare` goes where it went before.

### Universities

- Each card in the universities list has "Add to comparison: {university}" / "Adaugă la comparație:
  {university}", and "Remove from comparison: ..." once added. One more than the limit (2, or 3 with a package, [0040](decisions/0040-two-packages.md)) shows an `alert` "You can compare up to {max}
  universities." / "Poți compara cel mult {max} universități." with "Replace {university}" buttons and
  "Keep my selection". With at least one selected, a link "Compare universities ({n} of {max})" /
  "Compară universități ({n} din {max})" opens `/compare?tab=universities`.
- `GET /api/universities` adds to each university, keeping all existing fields:

```json
"comparison": { "facts": { "city": { "value": "Iasi", "status": "not_verified", "source_url": null, "retrieved_at": null, "academic_year": null } }, "official_url": "https://..." }
```

- `programs` of each university is `[{"id", "name"}]` (docs/decisions/0023-track-deadline.md).
- Facts, always all six, in this order, each shaped as a program's facts: `city`, `ownership`
  (`public` or `private`), `student_count`, `founded_year`, `teaching_languages`,
  `tuition_annual_eur`. The last two are always `unknown`. A missing, blank or zero value is
  `unknown`. There is no rank, acceptance rate, GPA or tuition figure in `comparison`.
- Labels: City / Oraș, Public or private / Publică sau privată, Students / Studenți, Founded /
  Anul înființării, Teaching languages / Limbi de predare, Tuition per year (EUR) / Taxă pe an
  (EUR). The founding year has no thousands separator.
- Each article also says what the student's results hold for it, under "Your matches" /
  "Potrivirile tale", from the programs listed in the results:
  - matches: "{n} of the programs in your results" / "{n} dintre programele din rezultatele tale",
    the best one as "Best match: {program} ({rank} of {total})" / "Cea mai bună potrivire: {program} ({rank} din
    {total})", and the fields;
  - none: "None of the programs in your results is at this university." / "Niciun program din rezultatele
    tale nu este la această universitate.";
  - no results: "Take the full quiz to see your matches here." / "Fă testul complet ca să vezi aici
    potrivirile tale."
  It never shows a score of 0 and never ranks universities.
- If the list cannot be loaded, the tab shows an `alert` with a "Try again" button.

### Files

- PDF and Excel order programs by university: universities by their best-ranked program in the
  file, then programs by rank. This replaces "by rank" for both files and the facts sheet. The
  rank column and "{rank} of {total}" keep the overall rank.
- The first page of the PDF lists the programs under their university, named once.
- That page adapts to the number of programs (1 to 12, the most the results show):
  - It opens with the UniHub logo as in the page header: the graduation cap on a blue square, drawn
    as vector shapes, next to the word "UniHub". The other pages do not have it.
  - All chosen programs are on it, with name, university, index and rank. The details start on page 2.
    More than 12 programs may continue on a second overview page.
  - The fewer programs, the larger their text and the space between them. All programs on the page
    use the same sizes. With ordinary names, a program's name is at least 20 pt for one or two
    programs. No text on the page is smaller than 8 pt.
  - The list fills the page: the space left over is shared between the programs, not left at the
    bottom. The notes on how to read the file are at the bottom of the page, above the page number.
    That the index is not an admission chance stays at the top.
  - With one to three programs the page also lists their strong and weak points and, with one or two, facts,
    each only if they fit for every program; the program's own page always has all of them. Facts are written as everywhere else, with "Unknown" and "Not verified".
  - No text overlaps other text or leaves the margins, also with long names.

### Package menu

- The services in the menu, their packages and states: `docs/decisions/0026-one-list-of-services.md`, changed by `docs/decisions/0040-two-packages.md`.
- The order of the header, the profile panel and the mobile menu: `docs/decisions/0025-navbar-order-and-profile-panel.md`.
- The mobile menu fits below the page header on any screen height. When its links need more room,
  the menu itself scrolls, so every link can be reached by touch and keyboard.
