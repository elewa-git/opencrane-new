# Conversation lifecycle journey

Date: 9 December 2026. Product source: `273fa9dfa`, rebased onto
`origin/main` at `b08aa01e6` (including the startup and member-removal fixes).

Journey on a fresh dev stack: **FAIL**.

## Fresh stack startup

Slot 1 was free and the one-minute load stayed below 8 for three minutes before
it was claimed. Slot 2 was the live pilot and was left alone. `up.sh --fresh
--id 1` completed the startup journey; `status.sh --id 1` reported every
service healthy. The welcome was completed, and the budget ceiling restore that
timed out on run 3 passed. Slot 1 was released after the browser work.

## Steps and results

1. Completed the welcome as the test member. **PASS**.
2. Started two group chats at 1280 px. **PASS**.
3. Resumed the first chat from Recent, reloaded it and saw its saved message.
   **PASS**.
4. Archived the second chat, reloaded it at 1280 px and checked it in Archived
   at 390 px. **PASS**.
5. The Owner reviewed and removed the first chat's creator. The removal review
   completed, and the Remove action succeeded. **PASS**. This confirms the
   older-grant review fix on the fresh stack.
6. The Owner close-after-removal step did not complete. The first group included
   the fixture Admin `zitadel-owner`, while the signed-in Owner is
   `jente-rosseel`. The Owner's direct link did not show the Participants or
   Close conversation controls. A retry with a disposable creator account
   authenticated successfully, but `/workspace/direct` showed a blank page with
   no controls for 30 seconds. No close event was sent. **NOT RUN**.

The close journey is unqualified. The run does not show whether the close
command works for an Owner in a correctly set up group.

## Screenshots

- [First chat resumed after reload at 1280 px](run5/first-chat-resumed-reloaded-1280.png)
- [Second chat archived after reload at 1280 px](run5/second-chat-archived-reloaded-1280.png)
- [Second chat archived after reload at 390 px](run5/second-chat-archived-reloaded-390.png)
- [Creator removed by the Owner at 1280 px](run5/creator-removed-1280.png)

## Logs and cleanup

Startup and service logs were copied to the private task receipt before teardown.
They are named `server.log`, `members.log`, `conversations.log`, `budgets.log`
and the other service names. No raw logs are in this repository.

Slot 1 was released with `down.sh --id 1` and then reported free. Slot 2, the
live pilot, was not used.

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
| Markdownlint | PASS: 656 files, 0 issues |
| Web tests and build | NOT RUN: no web source changed |

The checks ran after the fresh-stack journey. No tests, builds or lint ran before
it. The slice journey is **FAIL** because the close-after-removal browser step
did not complete. Startup, chat creation, resume, archive, creator removal,
checks and teardown passed.

The change contains 90 added plus deleted shipped-code lines. It reuses the
existing membership and role checks, close event and conditional append. It adds
no dependency, event field, database rule or screen.
