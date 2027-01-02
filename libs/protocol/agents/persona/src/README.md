# Checking persona revisions

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Persona review messages](../README.md) › Checking persona revisions

**Setting up a personal assistant**

Load the draft persona → **Compare it with the selected revision** → Offer or withhold approval

A persona describes how a personal assistant should help a member. Before the member
approves one, the website must know that the draft on screen is still the one they selected.
This code reads the list of drafts, the chosen draft and any approval record, then catches a
draft from an earlier survey.

## What it is responsible for

Read the list, the draft and the approval record. Compare the checked draft
to the selection before Web offers approval.

## Main files

[persona.ts](persona.ts) checks the replies and each change with
[the record ID rule](../../../../events/fields/src/ids.ts).
[persona.types.ts](persona.types.ts) describes the checked draft and progress.
[review.ts](review.ts) compares the revision ID, number and survey generation.

## How it connects

The website calls these checks during persona review and uses the result to decide whether
to offer approval.

The [survey summary](../../progress/src/progress.ts) supplies the saved step
numbers. The [survey package](../../survey/README.md) checks change requests
and names the status that confirms a save.

### Business logic

- The revision ID, number and survey generation must all match the selection.

<details>
<summary>Technical details</summary>

[Persona messages](../README.md) describe drafts and saved approvals.

</details>

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test`.
Read the [review examples](../test/README.md) to see when a draft becomes stale.
