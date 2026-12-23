# Saved survey fields

The [welcome survey package](../README.md) checks an answer before Web uses
it to fill in the next visit to the form.

## What it is responsible for

Keep the four step numbers and their fields together. These checks run in
memory. The browser decides what to show if an answer cannot be read.

## Main files

- [progress.ts](progress.ts) checks the saved steps, their times and the next step.
- [survey.ts](survey.ts) defines the four answer checks and the save and skip commands.
- [index.ts](index.ts) exports the checks and types to [Protocol](../../../main/src/index.ts).

## How it connects

The website reads a saved step from [Server](../../../../../apps/server/src/onboarding/routes.ts).
For example, a claim that the name belongs to step two fails the name check.
The browser cannot use that answer to fill in the first step.

## How to run or test it

Run the [public contract tests](../../../main/test/survey.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run libs/protocol/main/test/survey.test.ts
```
