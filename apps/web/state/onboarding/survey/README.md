# Survey progress and work

Resume the first unfinished question without losing a local edit.

## What it is responsible for

Keep each saved answer until Server confirms its replacement. Check
membership again when the member revisits the work step. A delayed
access refusal clears private answers even after a step change.

## Main files

[The survey store](survey.store.ts) selects the step, checks saves and
asks the page to focus the new heading. [Work](survey-work.ts) reads
groups and compares their ids regardless of display order.
[The work store](drafts/survey-work.store.ts) keeps the description and
group list together while a member checks changes.
[Name and choice drafts](drafts/README.md) hold the other answers.

[Survey choices](../../../../../libs/protocol/agents/survey/src/choices.ts) name the steps and answers.
[The types](survey.types.ts) describe which states and group data the form can display.

## How it connects

[The form](../../../src/app/features/agents/welcome/survey/README.md)
forwards input. The [progress reader](../progress/README.md) supplies
confirmed steps. [Requests](../requests/README.md) sends a save or skip
to Server. A lost reply leads to a status check with the original id.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Store tests](survey.store.spec.ts) check visit isolation.
[Work tests](survey-work.spec.ts) check group changes and text limits.
