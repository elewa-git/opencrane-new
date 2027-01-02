# Welcome and personal access

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Sign-in and session checks](../README.md) › Welcome and personal access

**Checking personal chat access**

Sign in as member → **Check welcome and membership** → Allow or refuse access

A new member must complete welcome before using personal chat. These tests check that the
server refuses earlier attempts. They also check that an assistant cannot read its owner's
private instructions after membership ends.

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

### Business logic

```mermaid
flowchart TD
  decision{"Welcome completed?"} -->|Yes| yesPath["Continue other access checks"]
  decision -->|No| noPath["Refuse personal chat"]
```

- Completing welcome does not guarantee chat access, because access, model and budget checks
  still apply.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/welcome
```
