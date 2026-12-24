# Name, style and task drafts

Keep editable answers in browser memory for one survey visit.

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
These stores use [Protocol](../../../../../../libs/protocol/agents/onboarding/README.md)
to recognise previous answers. The work and custom task fields share
[the same text checks](../survey-work.ts).

## How to run or test it

Run the [onboarding tests](../../README.md#how-to-run-or-test-it).
[Name tests](survey-name.store.spec.ts) cover late suggestions.
[Choice tests](survey-choices.store.spec.ts) cover damaged saved tasks
and changes to the order of a selection.
