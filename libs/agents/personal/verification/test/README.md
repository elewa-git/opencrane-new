# Personal verification checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal account verification agent](../README.md) › Personal verification checks

**Connecting a personal account**

Supply a local callback → **Run the identity check** → Compare calls and results

An account check should ask one safe question and stop if it fails. These tests watch what
the agent sends to Agent Gateway and what it gives back. A failure could mean that a request
can be changed, that the agent repeats a failed call on its own or that an unsafe tool name
gets through.

## What it is responsible for

Check that a valid request cannot be changed and a failed attempt cannot be
replayed. Refuse an unsafe name before the callback runs.

## Main files

[Identity checks](check.test.ts) compare every callback argument and count
calls on both success and failure.

## How it connects

The tests use a local callback in place of Agent Gateway, so they do not check a real
account or identity tool.

The [verification agent](../src/check.ts) receives a local callback. The tests
need no external tool, model service or credential.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
