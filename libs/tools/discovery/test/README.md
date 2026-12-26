# Tool discovery examples

Check which replies are safe to give to the catalogue reader.

## What it is responsible for

Check the allowed methods and cursor length, exercise malformed messages
and retain exact numbers in valid results.

## Main files

[Remote examples](remote.test.ts) send replies to the discovery reader using
the real request identifier or a deliberately different one.

## How it connects

The tests replace HTTPS with a local reply. The [Server tests](../../../../apps/server/test/tools/catalogue/mcp-discovery.test.ts)
exercise the same [reader](../src/remote.ts) during installation.

## How to run or test it

Run the [Discovery tests](../README.md#how-to-run-or-test-it) from the repository root.
