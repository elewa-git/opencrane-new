# Name, style and task drafts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Welcome state](../../README.md) › [Survey progress and work](../README.md) › Name, style and task drafts

**Holding survey drafts**

Restore saved answers → **Edit current answer** → Pass draft for saving

Members can edit their survey answers before saving them. This browser code keeps those
drafts in memory for one visit. If a suggested name arrives after the member has started
typing, their own text stays in place.

## What it is responsible for

Preserve a typed name when an account suggestion arrives late.
Ask for confirmation before a style change clears saved tasks.
Discard drafts when access ends.

## Main files

[Name](survey-name.store.ts) checks the name and optional pronouns.
[Choices](survey-choices.store.ts) restores the writing preferences
and checks suggested tasks and a custom request.
[Work](survey-work.store.ts) owns the description and group choices.
It drops a late group list when a member leaves the step. An access
refusal still clears private answers throughout the survey.

## How it connects

[The survey store](../survey.store.ts) decides when to send an answer.
These stores use [Protocol](../../../../../../libs/protocol/agents/survey/README.md)
to recognise previous answers. The work and custom task fields share
[the same text checks](../survey-work.ts).

### Business logic

- The member must confirm a writing style change before it clears saved tasks.
- If the member leaves the work step before its group list arrives, the browser ignores that
  list.
- If the server reports that access has ended, the browser clears every private draft in the
  survey.

## How to run or test it

Run the [onboarding tests](../../README.md#how-to-run-or-test-it).
[Name tests](survey-name.store.spec.ts) cover late suggestions.
[Choice tests](survey-choices.store.spec.ts) cover damaged saved tasks
and changes to the order of a selection.
