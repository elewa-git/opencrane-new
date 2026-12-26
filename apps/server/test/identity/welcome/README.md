# Welcome and personal access

Check when a new member can start work.

## What it is responsible for

Check which account enters a personal chat and what the server refuses before welcome
finishes. A personal assistant may read an approved persona only while its owner is a member.

## Main files

- [Personal assistant access](approved-persona.test.ts) checks the approved revision and
  withdraws membership during the read to verify that the text stays encrypted.
- [journey-identity.test.ts](journey-identity.test.ts)
- [welcome-ordering.test.ts](welcome-ordering.test.ts)
- [welcome-required.test.ts](welcome-required.test.ts)
- [onboarding-memory-access.test.ts](onboarding-memory-access.test.ts)

## How it connects

[Onboarding routes](../../../src/onboarding/README.md) read the saved progress that grants
access to the next step.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/welcome
```
