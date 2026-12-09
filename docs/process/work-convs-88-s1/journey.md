# Conversation lifecycle journey

Date: 9 December 2026. Product source: `c1f94b7eb` on `origin/main`.

Journey on a fresh dev stack: **FAIL**.

## Startup result

The fresh stack passed owner setup, provider setup and website readiness. Its
built-in startup journey then failed while restoring three saved budget ceilings.
The budgets worker timed out while reading its event stream. The budget view did
not show the saved ceilings, so the startup check failed with `Could not restore
every test ceiling`.

The requested conversation journey did not start. No welcome, chat, resume,
archive or close step was run at 1280 or 390 px. The Owner or Admin close case
was not run.

## Cleanup and private files

The sanitised startup and service logs were copied to the private task receipt
before teardown. The built-in startup journey wrote 16 screenshots. They were
copied to the private task receipt; they are not part of this conversation
journey. The requested browser journey wrote no screenshots.

Slot 1 was released with `down.sh --id 1`; its final status was free. Slot 2,
the live pilot, was not queried or used.

## Checks

| Check | Result |
| --- | --- |
| Changed tests, first run | PASS: 58 tests |
| Changed tests, second run | PASS: 58 tests |
| Typecheck | PASS |
| Event catalogue | PASS: 179 event types agree |
| Knip | PASS: exit 0; two existing configuration hints |
| Changelog lint | PASS |
| Changed-file ESLint | PASS |
| Markdownlint | PASS: 655 files, 0 issues |
| Fresh stack startup | FAIL: budgets worker event-stream read timed out; saved ceilings did not reach the budget view |
| Conversation lifecycle journey | NOT RUN: startup failed first |
| Teardown and final slot status | PASS |

The change contains 90 added plus deleted shipped-code lines. It reuses the
existing membership and role checks, close event and conditional append. It adds
no dependency, event field, database rule or screen.

## Work log

1. Rebased the branch onto `origin/main` at `c3edef4ef`.
2. Ran both changed test files twice and completed the listed static checks.
3. Waited for slot 1 to be free and the one-minute load to stay below 8 for at
   least three minutes.
4. Started a fresh stack on slot 1. The built-in journey failed because the
   budgets worker timed out reading its event stream while restoring ceilings.
5. Copied sanitised logs and startup screenshots to the private task receipt,
   released slot 1 and confirmed it was free.
