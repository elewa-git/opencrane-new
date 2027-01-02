# Saved Memory examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [Memory registry tests](../README.md) › Saved Memory examples

**Correcting or forgetting a saved fact**

Save the change to a fact → **Test its writer and revision** → Read the change during replay

After someone corrects or removes a remembered fact, later readers depend on the saved
record. These examples check who wrote it and which revision it changes. A failure could
mean that an invented version is trusted, that private text leaks into a reference or that
valid historical data can no longer be read.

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

The event registry supplies the definitions and examples, which the tests check against the
saved context reader and the public event parser.

The [event registry](../../../../libs/events/main/README.md) supplies the
definitions and examples. The tests check them against the
[saved context reader](../../../../libs/events/memory/context/README.md)
and the public event parser.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test`.
The [suite guide](../README.md) gives the type check.
