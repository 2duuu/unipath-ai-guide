# Documentation Index

All project documentation lives in this folder. Start with
[`project-structure.md`](project-structure.md) to see where the code lives.

## Architecture and planning

- [`roadmap.md`](roadmap.md): **what comes next, in the owner's order**
- [`hosting.md`](hosting.md): putting the website online, step by step, and backups
- [`project-structure.md`](project-structure.md): folder layout, where new code goes, commands
- [`contracts.md`](contracts.md): API contracts
- [`decisions/`](decisions/): design decisions
- [`tasks/llm-foundation.md`](tasks/llm-foundation.md): agent task for the LLM integration foundation

## Quiz

- [`quiz/quiz-v2-design.md`](quiz/quiz-v2-design.md): design of the current quiz and its scoring
- [`quiz/quiz-v1-backup.md`](quiz/quiz-v1-backup.md): the first quiz, and how to return to it

## Applications

- [`applications/applications-design.md`](applications/applications-design.md): design of the deadline calendar, the document checklist, and CV and letter training

## Backend

- [`backend/QUICK_REFERENCE.txt`](backend/QUICK_REFERENCE.txt)

## Database

- [`database/DATABASE_README.md`](database/DATABASE_README.md)
- [`database/DATABASE_FIELDS_EXTRACTION.md`](database/DATABASE_FIELDS_EXTRACTION.md)
- [`database/FIELD_USAGE_COMPARISON.md`](database/FIELD_USAGE_COMPARISON.md)
- [`database/PROGRAM_SPECIFIC_VALUES.md`](database/PROGRAM_SPECIFIC_VALUES.md)

## Integration

- [`integration/FRONTEND_BACKEND_INTEGRATION.md`](integration/FRONTEND_BACKEND_INTEGRATION.md)
- [`integration/BACKEND_INTEGRATION_GUIDE.md`](integration/BACKEND_INTEGRATION_GUIDE.md)
- [`integration/INTEGRATION_COMPLETE.md`](integration/INTEGRATION_COMPLETE.md)
- [`integration/FRONTEND_INTEGRATION_COMPLETE.md`](integration/FRONTEND_INTEGRATION_COMPLETE.md)

## Packages

- [`packages/services-plan.md`](packages/services-plan.md): approved plan for the services, their pages and packages
- [`packages/PACKAGE_SYSTEM_README.md`](packages/PACKAGE_SYSTEM_README.md)
- [`packages/PACKAGE_IMPLEMENTATION_SUMMARY.md`](packages/PACKAGE_IMPLEMENTATION_SUMMARY.md)
- [`packages/PACKAGE_QUICK_REFERENCE.md`](packages/PACKAGE_QUICK_REFERENCE.md)
- [`packages/PACKAGE_VISUAL_GUIDE.md`](packages/PACKAGE_VISUAL_GUIDE.md)
- [`applications/cost-calculator-design.md`](applications/cost-calculator-design.md): the idea of the cost calculator and its next steps; what is built is in [`decisions/0036-cost-calculator.md`](decisions/0036-cost-calculator.md)
- [`applications/cost-data-and-estimates.md`](applications/cost-data-and-estimates.md): **costs to collect with the university information**, and how to estimate the missing ones from city data

## Testing

- [`testing/QUICK_TEST.md`](testing/QUICK_TEST.md)
- [`testing/INITIAL_QUIZ_TESTS.md`](testing/INITIAL_QUIZ_TESTS.md)
- [`testing/INITIAL_QUIZ_MANUAL_TESTING.md`](testing/INITIAL_QUIZ_MANUAL_TESTING.md)
- `testing/reports/`: test-run reports from earlier development

## A note on older documents

The integration, package and testing documents were written as the features were built. File paths in them have been updated to the current layout (`backend/app/...`, `frontend/src/...`), but some details are historical:
- line counts and directory trees;
- instructions for copying the old `backend/frontend/` example components, which have since been removed.

Test reports in `testing/reports/` describe the results at the time they were written. To get current results, run the tests (see `project-structure.md`).
