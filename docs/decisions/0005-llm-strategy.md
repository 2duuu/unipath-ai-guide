# 0005: LLM strategy and "Explain my results"

Status: accepted for the first feature; the production provider is still to be chosen. [0035](0035-switching-between-ai-services.md) adds a list of services to switch between.


## Decision

1. **The LLM explains; it never decides.** Scores and ranking come from `MatchingEngine`.
   The model receives them as evidence, and any answer that disagrees is rejected.
2. **Off by default.** Without `LLM_ENABLED=true` and complete settings, the same endpoint
   returns a deterministic explanation built from the score components.
3. **One provider interface, with an OpenAI-compatible HTTP client first.** Many hosted
   services and self-hosted servers such as vLLM accept this format, so moving to an EU
   endpoint or a fine-tuned open-weight model is a configuration change. It uses `httpx`
   directly; no framework or vendor SDK. Another vendor needs one class implementing
   `LLMProvider.generate`.
4. **No default model or vendor.** Both must be set explicitly, so nobody's data goes to a
   service that was not chosen on purpose.
5. **Strict validation, then fallback.** Rules are in `docs/contracts.md`. We do not try to
   repair a bad answer.
6. **Saved results only, at university level.** Only initial quiz results are stored, and
   they list universities, so explanations are exploratory institution-level matches.
   The interface says so.

## Data handling

- Sent to the provider: validated quiz option IDs, score components and four catalog facts
  per university. Not sent: names, emails, user IDs, ages or free text.
- Academic level and budget level are preference data about a student. Before enabling a
  provider for real students, choose one with suitable data terms, and tell students.
- Logs contain token counts, method and fallback reason, never prompts or answers.
- The API key exists only in the backend environment.

## Budget

Monthly token limits per package tier are configurable. Two simultaneous requests can both
pass the check and exceed the limit by one call; that is acceptable at this scale.

## Consequences

- Explanations can only be as good as the catalog. No fact has a recorded source yet, so
  all are shown as unverified.
- Scores are recalculated from the current catalog. If the catalog changed after the quiz,
  they can differ from the saved score; the saved order is always kept.
- Quality is not measured yet. An evaluation set is needed before claiming any.

## Before enabling a provider for students

- Build an evaluation set and measure wrong rejections and missed claims. Known gaps: some
  admission wording still passes ("you'd be admitted", "you're in"), and some ordinary
  sentences are rejected ("there are dozens of student clubs").
- Cap reported token counts: an absurdly large count cannot be stored and returns a 500.
- Test with the chosen provider; some models may reject `temperature`, `max_tokens` or
  `response_format`. Slow response headers are not covered by the total deadline.
- Choose a provider with suitable data terms and tell students what is sent.

## Follow-ups for the panel

- After an error, move keyboard focus to "Try again".
- Put a real space before the "Not verified" badge, and mark English backend text with
  `lang="en"` when the page is in Romanian. Translating that text is a later step.
- Add an end-to-end journey for the panel.
