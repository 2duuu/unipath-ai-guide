# 0018: Quiz version 2, quiz and results pages

Status: accepted (part of the design approved by the owner on 2026-12-24). Task QUIZ-V2-4. The API is
in [0017](0017-quiz-v2-questions-and-scoring.md). Version 1's pages do not change.

`/quiz` stays the only page. It shows version 2's questions and results when the backend sends them
(a question has `optional: true`; a result has `scoring_version`). The number of the version
alone does not decide it, because the full quiz's questions carry none. All new interface text is under `quiz.v2` in `en.ts`
and `ro.ts`. The backend's `question`, `labels`, `descriptions` and `range_labels` are shown as they
are, without the capital letters of version 1.

## Questions

- The question is the group's accessible name. Every control is a native radio button, checkbox,
  select or text field with its label, so the keyboard and screen readers work without extra code.
  A description that differs from the label is shown under it and describes the control.
- **Skipping:** "Next" is always enabled, and reads "Skip" (`skip`) while the question is not
  answered. `not_sure` counts as an answer for the button.
- `choice`: radio buttons. `multiple_choice`: checkboxes.
- **Limit:** with `max_selections` chosen, the other checkboxes are disabled, except exclusive ones,
  and a status message says so (`limit(max)`).
- **Exclusive options:** choosing one clears the others, and choosing another clears it.
- `fields`: checkboxes as above. With two or more chosen, a radio group (`mainField`) asks for the
  main one. The first chosen field is the main one until the student picks another, and again if the
  main one is removed. The answer always has `main`.
- `grades`: radio buttons for the diploma; after choosing one with ranges, radio buttons for its
  ranges (`gradeRange`). Changing the diploma clears the range. "Next" is disabled while the range is
  missing, with a hint (`gradeRangeMissing`).
- `languages`: for every language a select with "I don't study in it" (`noLevel`) and the levels.
  Setting a level adds the language. With 5 languages, the other selects are disabled, with the
  status message.
- `place`: radio buttons; for `cities`, checkboxes with `cities` (group `cities`). Without a city the
  question is not answered.
- `text`: a text field with `max_length`.
- **Clearing:** `choice`, `grades` and `place` have a button (`clearAnswer`) as soon as something is
  chosen, because a radio button cannot be cleared again and a diploma without a range would block
  the quiz. It removes the whole answer, "Next" reads "Skip" again, and focus moves to the first
  radio button.
- `countries` is long: "Anywhere in Europe" is shown first.
- Going back and forth and switching the language keep all answers. Unanswered questions are not sent.

## Results

In this order, for universities (quick quiz) and programs (full quiz):

1. The heading and introduction, saying that a score shows how well a program matches the answers and
   is not a chance of admission (`scoreMeaning`).
2. If any shown result has `sample_data`, a visible notice that some values are invented (`sampleNotice`).
3. Ranked results as an ordered list. No "safety, target, reach" groups, badges or strategy box.
4. If nothing is ranked, a message instead of the list: `noneRanked` if there are unranked results,
   otherwise `noMatch`.
5. "Not enough information yet" (`unrankedTitle`, `unrankedIntro`): the unranked results without a
   score. Its introduction says that this is about our data, not about the program.
   If no result has an answered criterion, the student gave no answer that counts. Then
   `noAnswers` replaces `noneRanked`, and `noAnswersIntro` replaces `unrankedIntro`, because the
   missing information is not ours. The title is then `noAnswersTitle`.
6. What the filters removed (`filteredTitle`), one line for each: what it is, how many programs it
   removed, and how many of them only it removes (`filtered.<name>(removed, only)`).
7. In the quick quiz, how many universities have no programs in the catalog yet (`withoutPrograms(n)`).

**Each result** has a heading with its name and:

- the rank and the score rounded to a whole number, "79 out of 100" (`score(n)`);
- "Based on 10 of 14 criteria" (`coverage(known, answered)`), or `coverageNone` if nothing was answered;
- place; for a university its best program and the number of matching programs
  (`bestProgram(name)`, `matchingPrograms(n)`: "4 programs not ruled out by your answers"). An
  unranked university has no best program, so it says `oneProgram(name)` ("One of its programs:
  …") instead; for a program its university, degree, duration and
  language, with "unknown" for a missing value;
- **What matches** (`matches`): scored parts with at least 70% of their points, most points first, at most 3;
- **What does not match** (`mismatches`): scored parts with at most 40%, most missing points first, at most 3;
- **What we don't know** (`unknowns`): the unknown parts;
- the grades label (`gradesLabel.<value>`) if `grades` is not null;
- every notice (`notices.<name>`);
- `sampleTag` if it has `sample_data`;
- a disclosure "All criteria" (`allCriteria`), closed at first, with a table of the parts that were
  asked: name (`parts.<id>`), and "4 of 8 points" with at most one decimal, or "unknown".

## Actions

- As in version 1: full quiz, feedback, start over, and every finished quiz is saved without a button (0015),
  with its version. Comparing: `docs/decisions/0019-quiz-v2-comparison.md`.
- **Edit answers** is on both results pages. On the quick quiz's page it returns to its first question
  with all answers; the questions are requested again if they are not loaded. If the version has
  changed by then, the quiz starts over with the new questions and without the answers.
- Results are kept in memory while visiting other pages, as today, with everything the page needs.
- Saving sends the names and score of the ranked results. Without any, the main match is `quiz.noMatch`
  and the score 0. The saved results on the account page need no change.
- An answer that the backend refuses (422 with an object as `detail`) shows `quiz.v2.invalidAnswer`,
  never "[object Object]". The quiz stays open at the refused question (`question_id`; the current one
  if it is not in the quiz) with every answer, and the message, an alert, takes focus. It goes away
  when the student changes an answer or moves on, and the quiz can be submitted again.

- **A failed request**, in both versions of the quiz, shows the error with "Retry" (`common.retry`),
  which never loads the site again. It returns to the page the student was on, with focus on its
  heading and with every answer and result, or requests the first questions if there is nothing to
  return to. Without a connection the message is `common.connectionError`, in the interface language.
- Questions that arrive in another language than the one chosen meanwhile are requested again.
- "Previous" to the first question moves focus to the heading, because the button is then disabled.
- With reduced motion preferred, the quiz neither scrolls smoothly nor moves cards and buttons.

## Acceptance

Both languages, keyboard only, a 360 px wide screen without horizontal scrolling, focus on the new
heading after a change of step, and no answer in the URL, the console or `localStorage` (except the
existing copy that waits for a sign-in).
