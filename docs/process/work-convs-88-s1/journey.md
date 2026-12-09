# Conversation lifecycle journey

Date: 9 December 2026. Product source: `4b0d30597`, rebased onto
`origin/main` at `890bf852f` (which includes the fresh-stack startup fix).

Journey on a fresh dev stack: **FAIL**.

## Fresh stack startup

Slot 1 was free, slot 2 was the live pilot and was left alone. The one-minute
load stayed below 8 for three minutes before slot 1 was claimed. The fresh stack
started with `up.sh --fresh --id 1`; `status.sh --id 1` reported every service
healthy. Owner setup, provider setup and website readiness passed. Website
readiness took 57,796 ms. The full startup command took about 20 minutes.

The startup checks that ran passed, including welcome completion, browser chat
and the budget ceiling restore that failed on the earlier attempt. The optional
long-chat approvals check was skipped by the startup journey. The conversation
lifecycle journey below ran on this same fresh stack.

## Conversation lifecycle journey

1. Signed in as the test member at 1280 px. The fresh-stack startup had already
   completed the member's welcome; the welcome helper confirmed it was complete.
2. Opened the first direct chat from the recent list at 1280 px. This resumed
   the chat, and its saved message remained visible.
3. Started a group chat with the Owner and another colleague, then sent a message.
4. Returned to the first chat and archived it. Reload kept the archived notice at
   1280 px and 390 px.
5. Signed in as the Owner and opened the creator's removal screen. The screen
   said “Some older grants could not be checked”. Its “Try again” action returned
   the same result, and the Remove button stayed disabled.
6. Stopped here. The creator could not be removed through the product, so the
   Owner's close-after-removal journey was not run.

Screenshots:

- [First chat resumed at 1280 px](run4/first-chat-resumed-1280.png)
- [Group chat started at 1280 px](run4/second-group-created-1280.png)
- [First chat archived after reload at 1280 px](run4/first-chat-archived-reloaded-1280.png)
- [First chat archived after reload at 390 px](run4/first-chat-archived-reloaded-390.png)
- [Removal review after retry at 1280 px](run4/removal-review-retry.png)

## Failure evidence and cleanup

Sanitised startup and service logs, plus the startup screenshots, were copied to
the private task receipt before teardown. Log files are named `server.log`,
`members.log`, `conversations.log`, `budgets.log` and the other service names.
The repository receipt contains only the screenshots linked above and this
short step list.

Slot 1 was released with `down.sh --id 1`; its final status was free. Slot 2,
the live pilot, was not queried or used.

## Checks

The following gates passed before the rebase, on the earlier branch head
`81a46293c`:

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

No tests, builds or lint ran on the rebased head. The live conversation journey
is **FAIL** because the Owner could not remove the creator: the removal review
could not check older grants. The close-after-removal step is **NOT RUN**.
The teardown and final slot status are **PASS**.

The change contains 90 added plus deleted shipped-code lines. It reuses the
existing membership and role checks, close event and conditional append. It adds
no dependency, event field, database rule or screen.
