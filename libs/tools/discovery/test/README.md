# Tool discovery examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool discovery](../README.md) › Tool discovery examples

**Choosing tools for an assistant**

Request a tool list → **Test good and bad replies** → Pass safe replies to the catalogue

A tool service may send a damaged reply, or one that answers a different request. These
tests give the discovery reader local examples of both, along with valid results containing
precise numbers. A failure would mean that the catalogue could accept an unsafe reply, send
a request it should refuse or change an exact amount.

## What it is responsible for

Check the allowed methods and cursor length, exercise malformed messages
and retain exact numbers in valid results.

## Main files

[Remote examples](remote.test.ts) send replies to the discovery reader using
the real request identifier or a deliberately different one.

## How it connects

Developers use these examples when changing the reader, while separate server tests exercise
the same reader during installation.

The tests replace HTTPS with a local reply. The [Server tests](../../../../apps/server/test/tools/catalogue/mcp-discovery.test.ts)
exercise the same [reader](../src/remote.ts) during installation.

## How to run or test it

Run the [Discovery tests](../README.md#how-to-run-or-test-it) from the repository root.
