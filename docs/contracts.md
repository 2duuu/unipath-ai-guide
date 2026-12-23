# API contracts

## Explain my results (schema version 1)

Explains one saved quiz result. It never changes scores, ranking or eligibility.
Rationale: `docs/decisions/0005-llm-strategy.md`.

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
| 403 | The user's package lacks `ranked_recommendations`; an unrecognised package counts as free | `{"detail": "Your package does not include this feature"}` |
| 404 | The result does not exist **or belongs to someone else** (same body) | `{"detail": "Quiz result not found"}` |
| 422 | Invalid body, including an ID below 1 or above 2^63 - 1 | FastAPI validation error |

Order of checks: 401, 422, 403, 404. Provider problems and an exhausted budget are not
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
    `LLM_MONTHLY_TOKENS_<TIER>` (for example `LLM_MONTHLY_TOKENS_DECISION_CLARITY`).
- `service.py`
  - `get_llm_provider(settings)`: a FastAPI dependency; `None` when disabled or incomplete.
    Tests replace both dependencies with `app.dependency_overrides`.
  - Retries up to `max_retries` on `ProviderError`, never on invalid output.
- `app.db.database.LLMUsageDB` (table `llm_usage`): `student_profile_id`, `month`
  (`"YYYY-MM"`), `task` (`"explain_results"`), `input_tokens`, `output_tokens`, `created_at`.

### Frontend interfaces

- `src/services/llm.ts`: `explainResults(quizResultId: number): Promise<ExplainResultsResponse>`.
  Uses the saved access token; throws `Error` with a student-friendly message.
- `src/components/llm/ExplanationPanel.tsx`: `<ExplanationPanel quizResultId={12} />`,
  a named export. `Account.tsx` renders it under each saved result only when
  `packageInfo.features` includes `ranked_recommendations`.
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
| Error | `role="alert"` with a message and a "Try again" button |
