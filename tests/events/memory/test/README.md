# Saved Memory examples

Check which facts and review results a reader can trust during replay.

## What it is responsible for

Keep valid historical data readable. Refuse the wrong writer, invented
versions or private text in a record that may only refer to a fact.

## Main files

- [Corrections](memory-correction.test.ts) match a replacement to the previous fact.
- [Forgetting](memory-forgotten.test.ts) checks the next revision and the older format.
- [Cleanup](memory-cleanup.test.ts) checks what a worker may report after a change.
- [Saved context](recorded-context.test.ts) requires the original writer and conversation.
- [Nightly review](nightly-cap.test.ts) requires a fixed allowance in whole euro cents.

## How it connects

The [event registry](../../../../libs/events/main/README.md) supplies the
definitions and examples. The tests check them against the
[saved context reader](../../../../libs/events/memory/context/README.md)
and the public event parser.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test`.
The [suite guide](../README.md) gives the type check.
