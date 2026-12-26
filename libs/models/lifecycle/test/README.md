# Shutdown tests

Prove that one failure cannot leave the next service running.

## What it is responsible for

Check which operations finish and which errors reach the caller.

## Main files

[shutdown.test.ts](shutdown.test.ts) exercises immediate failures and
rejected promises in the same sequence as a real shutdown.

## How it connects

The tests run [the shutdown sequence](../src/shutdown.ts) with local functions.
They need no running gateway or event store.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
