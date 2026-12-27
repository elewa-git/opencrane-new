# Shutdown tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Private service shutdown](../README.md) › Shutdown tests

**Stopping a silo's private services**

Start a shutdown → **Make one step fail** → Check the remaining steps

One service may fail to close while others still need to stop. These tests cause immediate
and delayed failures, then check which steps finished and which errors reached the caller. A
failure here could mean that a real shutdown leaves a service running, changes the closing
order or hides an error.

## What it is responsible for

Check which operations finish and which errors reach the caller.

## Main files

[shutdown.test.ts](shutdown.test.ts) exercises immediate failures and
rejected promises in the same sequence as a real shutdown.

## How it connects

Developers run these checks with simple local functions when they change the shutdown
sequence, so no gateway or event store is needed.

The tests run [the shutdown sequence](../src/shutdown.ts) with local functions.
They need no running gateway or event store.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
