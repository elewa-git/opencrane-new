# Matching an interrupted write

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Recovering an interrupted Memory command](../README.md) › Matching an interrupted write

**Recovering a lost reply**

Receive a repeated command → **Match it to saved events** → Let the handler decide on retry

When a reply goes missing, the command handler needs to know whether the first attempt was
saved. This source folder matches a command to its original caller and keeps a private
record of attempts that are still unfinished. It does this without disclosing the fact
itself.

## What it is responsible for

Match the original caller and command without disclosing the fact. Leave
access checks and the decision to retry to the command handler.

## Main files

- [Command history](command-history.ts) calculates the reference and
  continues from the caller’s last event.
- [Lookup types](command-history.types.ts) name the store, request and recovery stage.
- [Journal](journal.ts) reads, replaces and clears one private record.

## How it connects

[Memory changes](../../changes/src/README.md) supplies event rows and the
directory. [Events](../../../events/README.md) defines the revision fields
that the journal checks when Server restarts.

### Business logic

- The search continues from the last event the caller already has.
- Each private record can be read, replaced or cleared, and its revision fields are checked
  when Server restarts.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it). The tests
use a private temporary directory for each file example.
