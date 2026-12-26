# Saved event examples

Keep old permission and dispatch records readable.

## What it is responsible for

Detect a changed name even when a reader and writer agree on the new spelling.

## Main files

- [Decision names](decision-event.test.ts) compares exported names with saved examples.
- [Call IDs](decision-call-id.test.ts) checks old records, control characters, routes and outcomes.

## How it connects

The examples use [the event names](../src/decision-event.ts) without a database or event log.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
