# Saved survey and step summary

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Saved survey progress](../README.md) › Saved survey and step summary

**Setting up a personal assistant**

Receive the saved progress → **Check each step and its position** → Restore the survey or show a later screen

When a member returns to setup, the website must work out where they stopped. This code
checks each saved step, its time and the step that follows. The survey gets the answers it
can restore, and later screens get a summary with the answers removed.

## What it is responsible for

Check each step against its position. Give the survey the answers it can
restore and give later screens only the step numbers.

## Main files

- [progress.types.ts](progress.types.ts) describes the survey Web can restore.
- [progress.ts](progress.ts) checks the state, saved steps, their times and the next step.
  It also provides the summary that leaves out the answers.

## How it connects

The survey uses the full result to refill its forms, while the welcome chat uses the summary
to see which steps are complete.

[Survey](../../survey/README.md) recognises each answer.
[Welcome](../../welcome/README.md) uses the summary to check which steps
are complete. Neither check sends a request or writes a record.

### Business logic

```mermaid
flowchart TD
  decision{"Is this the survey screen?"} -->|Yes| yesPath["Give restorable answers"]
  decision -->|No| noPath["Give step numbers only"]
```

- Every saved step must match its position in the survey.
- Later screens receive step numbers only, which keeps private answers out of view.
- These checks never send a request or write a record.

<details>
<summary>Technical details</summary>

The [progress package](../README.md) checks which steps a person has saved.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/progress/test`
from the repository root. The [test guide](../test/README.md) describes the fixtures.
