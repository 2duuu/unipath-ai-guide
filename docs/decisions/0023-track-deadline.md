# 0023: "Track deadline" on programs

Owner, 2026-12-25: a button on compared programs and in the university search that asks for confirmation and adds the program to the
deadline page, only for Prepare to Apply and Guided Support. It builds on 0021 and replaces its button "Add to my applications".

## Where

- On each program of version 2's full results and of the comparison, as before.
- In the details of a university on `/universities`, which now list its programs. The search there finds program names too, ignoring case;
  a card found that way names the matching programs.
- Only when the account may edit (`can_edit`, feature `deadline_timeline`). Without it, and signed out, the button is not there. The list
  of programs and the search are for everyone. The server checks the package again.
- A program that is already tracked has the text and the link to "My applications" instead, as before.

## Confirmation

The button "Track deadline: {program}, {university}" opens a dialog; nothing is sent before it is confirmed. It names the program, says
where it goes, and has an optional date field.

- **No deadline is filled in.** The catalog has no verified one: its only date is invented. The dialog says so and never shows that date.
  A student who knows the deadline can enter it. When verified dates with source and academic year exist, the dialog lists
  them and confirming adds them; that needs its own contract, and 0021 already has the fields for the source.
- Confirming sends `POST /api/applications` with `program_id`. With a date it then sends `POST /api/application-dates` for that application,
  titled "Application deadline" / "Termen de înscriere", without time and note. A double click sends each once.
- If the program cannot be added, the dialog stays open with the reason and what was typed. If only the date fails, it says that the
  program was added and the date was not; trying again sends only the date.
- The date follows 0021's limits (2000 to 2100); a wrong or incomplete one is refused with a message and focus on the field.
- While it is sending, the dialog stays open: Cancel, Escape, the close button and a click outside do nothing, so that nothing is sent twice or
  fails unseen. Once the answer is there, they work again.
- Before that, Cancel, Escape and closing send nothing, and focus returns to the button. After success, focus moves to the link that took its place.

## API

`GET /api/universities` adds `programs` to each university: `[{"id", "name"}]`, by name, then ID; empty if it has none. `name` is the
one that results show. Everything else stays.

## Texts

| English | Romanian |
| --- | --- |
| Track deadline | Urmărește termenul |
| Track the deadline of this program? | Urmărești termenul acestui program? |
| The program is added to My applications in your profile, where you follow your deadlines. | Programul se adaugă la Candidaturile mele din profilul tău, unde îți urmărești termenele. |
| We have no verified deadline for this program yet, so we cannot fill it in for you. If you know it from the university's official website, enter it here. You can also add it later. | Nu avem încă un termen verificat pentru acest program, așa că nu îl putem completa în locul tău. Dacă îl știi de pe site-ul oficial al universității, completează-l aici. Îl poți adăuga și mai târziu. |
| Application deadline (optional) | Termen de înscriere (opțional) |
| Add to my applications | Adaugă la candidaturile mele |
| The program was added, but the date was not saved. Please try again. | Programul a fost adăugat, dar data nu a fost salvată. Te rugăm să încerci din nou. |
| Search universities or programs... | Caută universități sau programe... |
| Matching programs: | Programe găsite: |
