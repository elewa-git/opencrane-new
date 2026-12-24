# Welcome message checks

The [welcome package](../README.md) checks what Web needs to resume the
survey, display the right version of a persona and reopen a welcome chat.

## What it is responsible for

Keep the four step numbers and their fields together. These checks run in
memory. The browser decides what to show if an answer cannot be read.

## Main files

- [progress.ts](progress.ts) checks the next page, saved steps, their times and the next step.
- [commands.types.ts](commands.types.ts) gives each screen the commands it can send.
- [Survey commands](../../survey/src/survey-commands.ts) checks changes to the survey and persona.
- [Survey fields](../../survey/src/survey.ts) check the four answers and save status.
- [persona.ts](persona.ts) checks revisions, approval and the outcome of a restart.
- [welcome.ts](welcome.ts) checks the saved question, answer, archive choice and receipt.
- [welcome-commands.ts](welcome-commands.ts) checks requests to start or answer a welcome.
- [index.ts](index.ts) exports the checks and types to [Protocol](../../../main/src/index.ts).

## How it connects

The website reads a saved step from [Server](../../../../../apps/server/src/onboarding/routes.ts).
For example, a claim that the name belongs to step two fails the name check.
The browser cannot use that answer to fill in the first step.

## How to run or test it

Run the [public contract tests](../test/survey.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/main/test/{onboarding-entry,persona,welcome}.test.ts
```
