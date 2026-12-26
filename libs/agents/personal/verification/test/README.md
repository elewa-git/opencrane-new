# Personal verification checks

Observe what the agent sends to Gateway and what it returns to its caller.

## What it is responsible for

Check that a valid request cannot be changed and a failed attempt cannot be
replayed. Refuse an unsafe name before the callback runs.

## Main files

[Identity checks](check.test.ts) compare every callback argument and count
calls on both success and failure.

## How it connects

The [verification agent](../src/check.ts) receives a local callback. The tests
need no external tool, model service or credential.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
