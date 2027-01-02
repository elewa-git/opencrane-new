# Restoring welcome progress

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Saved survey progress](../README.md) › Restoring welcome progress

**Setting up a personal assistant**

Load sample saved progress → **Check answers, positions and times** → Confirm where the member resumes

A member who signs in again should find their answers and the right next step. These tests
try all six saved states, along with malformed times, misplaced steps and answers that need
correcting. A failure could mean that someone resumes in the wrong place, loses a restorable
answer or has private text left in a summary.

## What it is responsible for

Check the saved answers, the position and the next step a member can resume.

## Main files

[Progress examples](progress.test.ts) cover the saved answer in all six states,
malformed times, positions and steps, and answers that need correcting.
They check that summaries keep step numbers and discard private text and times.

## How it connects

Developers run these examples in memory after changing the progress checks, without a
browser or a running server.

The tests use [progress](../src/progress.ts) and [survey answers](../../survey/README.md) in memory.
They need neither a browser nor a running Server.

## How to run or test it

From the root run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/progress/test`.
