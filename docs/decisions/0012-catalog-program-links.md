# 0012: Repair the program-to-university links

Status: accepted by the owner on 2026-12-23.

## Problem

On 2026-01-20 the universities in the catalog were renumbered, but the programs kept their old
`university_id`. Since then 29 of the 37 programs belonged to the wrong university, for example
Medicine to the civil engineering university.

## Decision

Restore the links that the repository's own history holds from before the renumbering. Only
`programs.university_id` changes; no program, ID or other value does.

| Program IDs | Was linked to | Belongs to |
| --- | --- | --- |
| 8–13 | 2, Universitatea Tehnica de Constructii din Bucuresti | 23, Universitatea Ovidius din Constanta |
| 14–20 | 3, Universitatea de Arhitectura si Urbanism - Ion Mincu din Bucuresti | 30, Universitatea Alexandru Ioan Cuza din Iasi |
| 21–25 | 4, Universitatea de Stiinte Agronomice si Medicina Veterinara din Bucuresti | 44, Universitatea Politehnica Timisoara |
| 26–27 | 5, Universitatea din Bucuresti | 19, Universitatea Babes-Bolyai din Cluj-Napoca |
| 28–31 | 6, Universitatea de Medicina si Farmacie Carol Davila din Bucuresti | 58, Universitatea Romano-Americana din Bucuresti |
| 32–33 | 7, Academia de Studii Economice din Bucuresti | 5, Universitatea din Bucuresti |
| 34–36 | 8, Universitatea Nationala de Muzica din Bucuresti | 6, Universitatea de Medicina si Farmacie Carol Davila din Bucuresti |

Programs 1–7 (Politehnica Bucuresti) and 37 (the test university) are unchanged.

## Consequences

- The restored links have no recorded source either. They are what the catalog said originally,
  not verified facts.
- `programs.tuition_annual_eur` was copied from the wrong universities after the renumbering, so
  29 values are wrong. They stay in the file, because the budget score reads them and changing
  the score is a separate decision, but program tuition is no longer shown (0013).
- Full quiz scores do not change. The quick quiz's "strong programs" and its field scores do,
  because they are derived from each university's programs.
- Universities with program data are still few: 8, plus the test university.
