# Survey field checks

[Survey messages](../README.md) keep saved answers separate from commands
that ask Server to check and save new answers.

## What it is responsible for

Check the fields Web can restore and the fields Personal onboarding receives
for a save, skip, restart, revision or approval.

## Main files

- [choices.ts](choices.ts) names the steps, their count, answer choices, changes and save results.
- [survey.ts](survey.ts) checks each answer and the result of a save.
- [survey.types.ts](survey.types.ts) gives each screen just the commands it can send.
- [survey-commands.ts](survey-commands.ts) selects a command by its operation.

## How it connects

The browser can import the answer checks without loading the command checks.
[Saved choices](../../../../events/agents/onboarding/src/survey-choices.ts) supply
the field validators and browser labels without loading the encryption checks.
New answers use the [event rules](../../../../events/agents/onboarding/src/survey.ts)
so the handler and the reader agree about valid text and group IDs.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test/survey.test.ts`
from the repository root. The [examples](../../onboarding/test/README.md)
also exercise progress after a save.
