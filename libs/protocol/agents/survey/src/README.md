# Survey field checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Welcome survey answers](../README.md) › Survey field checks

**Setting up a personal assistant**

Fill in a survey step → **Check the answer or change** → Read the save result

Reading an old answer and saving a new one are separate jobs. This code checks the fields
that the website can restore, and the requests to save, skip, restart, revise or approve.
Keeping them apart lets the browser load only the answer checks when that is all it needs.

## What it is responsible for

Check the fields Web can restore and the fields Personal onboarding receives
for a save, skip, restart, revision or approval.

## Main files

- [choices.ts](choices.ts) names the steps, their count, answer choices, changes and save results.
- [survey.ts](survey.ts) checks each answer and the result of a save.
- [survey.types.ts](survey.types.ts) gives each screen just the commands it can send.
- [survey-commands.ts](survey-commands.ts) selects a command by its operation.

## How it connects

The website uses the answer checks to refill forms, and the personal onboarding service uses
the command checks when a change arrives.

The browser can import the answer checks without loading the command checks.
[Saved choices](../../../../events/agents/onboarding/src/survey-choices.ts) supply
the field validators and browser labels without loading the encryption checks.
New answers use the [event rules](../../../../events/agents/onboarding/src/survey.ts)
so the handler and the reader agree about valid text and group IDs.

### Business logic

- Each screen is given only the commands it can send.
- New answers follow the same text and group ID rules when they are saved and when they are
  read.

<details>
<summary>Technical details</summary>

[Survey messages](../README.md) keep saved answers separate from commands
that ask Server to check and save new answers.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/survey/test`
from the repository root. The [test guide](../test/README.md) describes
which answers, commands and receipts the examples cover.
