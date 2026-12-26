# Recognising Computer state changes

Check which recorded events can change the Computer used by an assistant.

## What it is responsible for

Keep chat, desktop viewing and control requests separate from the six
state transitions used to recover a Computer.

## Main files

[Lifecycle tests](lifecycle.test.ts) use independent wire examples for
both the named event check and the stored record check. They verify
token references on a new claim and permit older readiness and resume
records without a generation.

## How it connects

Run the [lifecycle check](../src/lifecycle.ts) in memory. These tests
need no database or running Computer.

## How to run or test it

From the repository root, run the checks with Vitest.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/events/computers/main/test
```
