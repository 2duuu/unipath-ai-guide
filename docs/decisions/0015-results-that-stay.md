# 0015: The comparison stays after the quiz

Status: accepted by the owner on 2026-12-24: a student takes the quiz once and can then compare
anytime, with the results in the account.
Contract: `docs/contracts.md`, "Results that stay". Replaces "in memory only" and "nothing new is stored"
in 0013 and 0014 for the comparison.

## Decision

1. **Signed in: in the account.** The latest full quiz's comparison is saved automatically, and the page
   says so. It works on any device until the next full quiz or until the student deletes it.
2. **Signed out: in the open tab** (`sessionStorage`). It survives a reload, not closing the tab. Many
   students share a computer at school, so results do not stay in the browser for the next person.
3. **Only the comparison is kept,** not the answers or the profile token. It still says something about the
   student, such as a matching field of interest, so it is treated as personal data: never logged, never
   in URLs, one row per account, deleted with one button.
4. **The server accepts only results that it signed itself,** so scores cannot be made up.
5. **Saved results are not calculated again.** They show their date.

6. **Every finished quiz is saved to the account's history,** answers included, without a "Save" button:
   at once when signed in, or after the next login or signup in the same tab. The results page says so.
   Answers no longer wait in `localStorage` for a login.

7. **Students can delete each saved quiz** on the account page, with its answers and the second copy that
   the quick quiz stores for "AI results".

8. **Each tab keeps its own student.** If someone else signs in in another tab, this tab goes on as the student it
   shows, so a quiz is never saved in the wrong account. Switching the tab to the new student was not chosen:
   it would throw away a quiz in progress.

## Not chosen

- Keeping signed-out results in the browser for some weeks: more convenient, but visible to the next
  person on a shared computer.
- Calculating the results again from saved answers: it would mean keeping the answers.

## Limitations

- Facts and scores can be older than the catalog. A new quiz updates them.
- There is no page for older results; each account has one set.
