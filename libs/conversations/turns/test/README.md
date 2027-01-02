# Stop and report ordering

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Stopping a turn](../README.md) › Stop and report ordering

**Testing Stop and report ordering**

Hold one save open → **Start competing writes** → Check finish order

Someone may press Stop while a Computer report is still being saved. These tests hold one
save open, start another and check which finishes first. They would catch a late report
overtaking Stop, a failed save leaving other writers waiting forever, or a Stop request
delaying a different chat or store.

## What it is responsible for

Check that a failed save cannot leave another writer waiting forever.
Check that Stop takes the next place after a report already being saved.
Stop in a different chat or store must remain independent.

## Main files

[Priority cases](write-priority.test.ts) hold one save open, start another
and check which one may finish first.

## How it connects

Each example calls [the write helper](../src/write-priority.ts) with a
store object and a chat subject. The callbacks control completion with
promises. The test runs without a Computer or database.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run libs/conversations/turns/test/write-priority.test.ts`.
