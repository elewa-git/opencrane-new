# Receipt examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event write receipts](../README.md) › Receipt examples

**Checking that write results stay clear**

Read the published names → **Compare them with examples** → Report any difference

Callers rely on fixed names to tell a saved change from an uncertain one. These tests
compare the published names with examples written independently. A failure may mean that a
name has changed, so a caller could misread a refusal or miss a saved event.

## What it is responsible for

Pin the names that distinguish a confirmed result from an uncertain one.

## Main files

[Receipt examples](append-receipt.test.ts) check statuses, refusals and recovery.

## How it connects

Compare the [published values](../src/append-receipt.ts) with independent examples.
The [store tests](../../../../tests/integration/event-store/writes/test/append-outcomes.test.ts) exercise NATS separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/receipts/test`.
