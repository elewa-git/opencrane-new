# Profile index tests

The same saved events must recreate the same profile list after a restart.

## What it is responsible for

Check the saved columns, duplicate events and the order after a rebuild.

## Main files

[connection-profiles.test.ts](connection-profiles.test.ts) supplies personal
records from two silos and records that must leave the table empty.

## How it connects

The [projection](../src/connection-profiles.ts) runs against the
[PGlite adapter](../../../main/src/pglite.ts) with a fresh in-memory database.
The test opens no account or network connection.

## How to run or test it

Run the [package test](../README.md#how-to-run-or-test-it).
