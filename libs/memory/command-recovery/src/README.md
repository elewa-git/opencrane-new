# Matching an interrupted write

Find a Memory command in a scope’s saved events and keep track of unfinished attempts.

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

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it). The tests
use a private temporary directory for each file example.
