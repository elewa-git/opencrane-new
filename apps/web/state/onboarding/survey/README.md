# Survey progress and work

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Welcome state](../README.md) › Survey progress and work

**Managing survey progress**

Load saved answers → **Edit current step** → Save or skip survey

Members can leave the survey and return to their first unfinished question. This browser
code keeps each saved answer until the server confirms a replacement. It also checks the
member's groups again when they return to the work step.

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

### Business logic

- If the server reports that access has ended, the browser clears private answers even if
  the member has moved to another step.
- If a reply is lost, the browser checks whether the original change was saved before
  sending it again.
- A member may skip the survey to browse the workspace, but must complete setup before
  sending a personal chat message.

<details>
<summary>Technical details</summary>

Resume the first unfinished question without losing a local edit.

</details>

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Store tests](survey.store.spec.ts) check visit isolation.
[Work tests](survey-work.spec.ts) check group changes and text limits.
