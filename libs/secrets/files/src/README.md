# Publishing private files

Publish a complete value under a checked reference before a reader can open it.

## What it is responsible for

Check the reference before building a path. Keep the first complete copy and
remove temporary files even when a competing writer already finished.

## Main files

[Provider files](provider-secrets.ts) supplies save, read and removal operations.
[Missing files](missing.ts) recognises the Node error code for an absent path.

## How it connects

The caller supplies a private directory. Node links files on that filesystem.
The [connection journal](../../main/src/custody/connection-stage-journal.ts)
stores its recovery records separately from provider keys.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) on a local filesystem.
