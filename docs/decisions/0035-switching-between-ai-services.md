# 0035: Switching between AI services

Status: accepted. It adds to [0005](0005-llm-strategy.md), [0031](0031-rephrasing-with-ai-in-the-cv.md), [0032](0032-interview-for-a-cv-entry.md) and [0033](0033-motivation-letter.md), whose rules on checks, budget, privacy and logs hold here unless this page says otherwise.

Decided by the owner (2026-12-30):

- When a free limit is reached, the site moves to another free model. One account at each company, no second accounts to get around a limit.
- The order: Cloudflare Gemma 4 26B, Groq Qwen 3.8 27B, Groq gpt-oss 120B, Groq gpt-oss 20B.
- Users are not under 18 at the start of the MVP, so there are no age checks and no consent of parents for now. The AI for students' own texts still **stays off in production**.

## Settings

The existing `LLM_*` variables describe the first service. With only those, everything works as before, including `LLM_MAX_RETRIES`. `LLM_BACKUPS` is an optional JSON list with the next services, in order:

```json
[{"service_name": "Groq", "base_url": "https://api.groq.com/openai/v1", "model": "qwen/qwen3.8-27b",
  "api_key_variable": "GROQ_API_KEY", "extra_body": {"reasoning_effort": "none"}}]
```

- Every field except `extra_body` is required and not empty. No other field is allowed. The key is not in the list: `api_key_variable` names the environment variable that holds it, so one key can serve several models.
- As with the other settings, anything invalid (not a list, a wrong address, a missing field, an empty key variable) turns the AI off. The log names only the setting `backups`, never a value.
- In code: `LLMSettings.backups` is a list of `LLMBackup(service_name, base_url, model, api_key, extra_body)`, where `api_key` holds the key itself and never shows in a `repr`.
- Timeout, output limit and monthly limits are shared by all services.

## Which service answers

`get_llm_provider(settings)` returns a `SwitchingProvider(settings, client=None)` from `app/llm/switching.py` when there are backups, and the plain provider otherwise. `client` is an optional `httpx.Client`, as in `OpenAICompatibleProvider`. One `generate` asks the first service that is not paused, and goes to the next one when it fails. Each service is asked **at most once** for a request, because refused requests count towards Groq's limits; so `LLM_MAX_RETRIES` is not used when there are backups.

| What happened | Pause |
| --- | --- |
| Status 429 with a `Retry-After` in seconds (whole or decimal, not negative) | That long, at least 1 second and at most 24 hours |
| Status 429 with Cloudflare's code `3036` or the words "daily free allocation" in the body (daily limit) and no usable `Retry-After` | 1 hour |
| Any other 429, status 408 or 5xx, no connection, timeout, unreadable or too large response | 1 minute |
| Status 401, 402, 403 or 404 (key refused, paid only, model gone) | 1 hour, with a warning in the log |
| Any other status (such as 400 or 413) | None: this request was the problem. The next service is asked |

- Cloudflare does not say when its day starts, in what we could read in full, so after its daily limit it is tried again once an hour. We have not seen its real answer to a used-up day, only its documentation; if it looks different, the pause is 1 minute, which still works.
- An answer that arrives but fails our checks does not lead to another service: the fixed ideas stay, as before.
- When every service is paused or fails, `generate` raises a `ProviderError`, and the student gets the existing `provider_unavailable`.
- All tries for one request together get 25 seconds, because the page waits 30. As in 0005, the limit of one try holds for each step on the network. No try gets more than what is left of that, or more than `LLM_TIMEOUT_SECONDS`. When nothing is left, no other service is asked. One request of the page can mean up to three requests to the AI (0033), each with its own 25 seconds; a slow service is paused after the first, so the next ones are quick. A service that was cut short by this total, with less time than `LLM_TIMEOUT_SECONDS`, is not paused.

## Pauses

Table `llm_pauses` (`LLMPauseDB`): `service` (primary key, the text `<service_name>/<model>`) and `until` (Unix time). It holds nothing about students. A pause survives a restart and holds for all server processes. It is over once `until` has passed. A new pause never shortens a longer one that another request has just written. If the table cannot be read or written, the services are asked as if nothing was paused, and the student still gets the answer.

No request holds a connection to the database while it waits for an AI service: `ask` gives the student's back after it has checked the budget, and each look at the pauses uses a short one of its own. So a request never needs two at once.

The log says which service failed, the status or kind of error, and the length of the pause. It never holds a key, an address, a response body, or a student's text.

## Budget

The monthly limit for each student counts the tokens of all services together, as one total. Only the answer that was used is counted.

## What the student sees

The owner decided on 2026-12-30, after seeing the first version, that students do not need to know which AI company or model helps them. So the page names none, before or after the answer. The notice before the button still says that the text goes to an AI service, and what is sent.

`GET /api/training` returns `"rephrase": true` when this student can use the AI, and `false` otherwise, in place of `{"service": "Cloudflare"}` and `null`. No name of a company or model is in any answer of the API. `LLM_SERVICE_NAME` is still required; it is only for the log and the pauses.

Before real students use it, the privacy policy (roadmap, "Launch preparation") must say which companies receive texts.

## Tests

Automatic tests never call a real service. They cover the settings, every row of the table above, the order, the total time, restarts, broken storage, logs, the shared budget, production, and the notice without names in both languages. The models were compared by hand with invented texts.

Tried on 2026-12-30 with two invented CV entries, on the real services: each of the four answered through the switch, in English and Romanian, and all answers passed the checks. Gemma once took longer than 10 seconds; the site paused it and Qwen answered, so the student would have waited about 11 seconds. Cloudflare answers status 400, not 404, for a model that does not exist, so such a model is asked again with each request. gpt-oss 120B still writes some Romanian CV lines without "I" ("Creat un site"). A used-up day at Cloudflare was not tried.
