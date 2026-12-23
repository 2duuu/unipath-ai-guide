# 0014: A page of its own for comparisons, and comparing universities

Status: the owner asked to start on 2026-12-23 and is still thinking about details, so parts may
change. Contract: `docs/contracts.md`, "Comparison page".

## Decision

1. **Comparisons move to `/compare`,** with a "Programs" and a "Universities" tab. The quiz results
   keep the "Add to comparison" buttons and link to the page.
2. **Results stay in memory while the site is open,** also when the student visits other pages.
   Without this the page would lose them. A reload, "Start over" and signing out still clear them.
   Nothing new goes into storage or URLs.
3. **Any university can be compared, without the quiz.** Students add them from the universities
   list or on the page. Universities are not scored: the page shows catalog facts, and the
   student's own matches at that university if there are any.
4. **Facts follow 0013.** Values without a source are "Not verified". Tuition is "Unknown". Teaching
   languages are "Unknown" too: 88 of 89 records hold the same value, so it is a placeholder.
   National rank and acceptance rate are left out.
5. **The PDF and Excel list programs by university,** the one with the best match first. Each
   program keeps its overall rank.
6. **Comparing is free, so every signed-in student sees it in the package menu.** The entry for the
   PDF and Excel opens the page if the package includes it, and the packages page if not.

## Consequences and limitations

- Only 9 of the 89 universities have programs in the catalog, one of them the test university, so
  most university comparisons show general facts only.
- The universities list still shows tuition, rank and acceptance rate without a source.
- The files cover programs only.
