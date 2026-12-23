# Survey progress and revisions

A member can return to the last saved step or restart the survey. The same
history also tells Server which persona revision the member approved.

## What it is responsible for

Keep a survey’s saved steps in order. Check the current generation and the last
revision before accepting a change. A repeated command can recover its original
result without saving a second change.

## Main files

- [commands.ts](commands.ts) checks the request, protects the private text and records one change.
- [history.ts](history.ts) reads saved progress, command references and previous approvals.

## How it connects

[Server](../../../../../../apps/server/src/onboarding/routes.ts) identifies the
member before asking for a read or a save. [Protocol](../../../../../protocol/agents/onboarding/README.md) checks
which fields belong to that command. [Conversations](../../../../../conversations/README.md)
checks current access. The [persona code](../persona/README.md) uses saved answers
to prepare the first revision. [Welcome](../welcome/README.md) uses the same
history to check which question the member can answer.

## How to run or test it

Use the [survey and recovery tests](../../README.md#how-to-run-or-test-it).
