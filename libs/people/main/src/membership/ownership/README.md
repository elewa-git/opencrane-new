# Ownership

An appointment can require confirmation from the new owner.

## What it is responsible for

Read appointments in order and keep unconfirmed changes out of the owner list.

## Main files

- [ownership-confirmation.ts](ownership-confirmation.ts) confirms a saved appointment once.
- [ownership.ts](ownership.ts) checks the saved owner list and member records.

## How it connects

The [People library](../../../README.md) exposes these operations to callers.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run libs/models/main/test/ownership-migration.test.ts
```
