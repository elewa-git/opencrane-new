# Requests to change a saved fact

Keep a member's request distinct from an assistant's correction.

## What it is responsible for

Check valid and malformed paths and inputs for correction and removal.

## Main files

[memory-target.test.ts](memory-target.test.ts) includes ambiguous paths,
missing or unexpected dependencies and attempts to send text during removal.
It also checks that revisions are positive safe integers.

## How it connects

The [input checks](../src/README.md) run without a service or a database.
[Memory changes](../../../../memory/changes/README.md) decides who may write.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/changes/test` at the root.
