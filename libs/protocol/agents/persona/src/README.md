# Checking persona revisions

[Persona messages](../README.md) describe drafts and saved approvals.

## What it is responsible for

Read the list, the draft and the approval record. Compare the checked draft
to the selection before Web offers approval.

## Main files

[persona.ts](persona.ts) checks the replies and each change with
[the record ID rule](../../../../events/fields/src/ids.ts).
[persona.types.ts](persona.types.ts) describes the checked draft and progress.
[review.ts](review.ts) compares the revision ID, number and survey generation.

## How it connects

The [survey summary](../../onboarding/src/progress.ts) supplies the saved step
numbers. The [survey package](../../survey/README.md) checks change requests
and names the status that confirms a save.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test`.
Read the [review examples](../test/README.md) to see when a draft becomes stale.
