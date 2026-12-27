# Recognising Computer state changes

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Computer lifecycle and profiles](../README.md) › Recognising Computer state changes

**Testing Computer lifecycle recognition**

Load saved event examples → **Run both lifecycle checks** → Report any wrong result

Recovery depends on knowing which events changed the state of a Computer. These tests keep
chat, desktop viewing and control requests separate from the six state changes used for
recovery. They also check token references on new claims and accept older readiness and
resume records that have no generation. A failure warns that ordinary activity could be
mistaken for a state change or that a valid older record could be rejected.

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
