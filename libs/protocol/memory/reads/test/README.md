# Memory reply examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Reading Memory](../README.md) › Memory reply examples

**Reading saved memory**

Receive a memory reply → **Test changed access** → Show only allowed content

These examples show what a reader receives when someone's access changes. Some deliberately
include old private text and links, so the tests can confirm that both are discarded. A
failure could mean that the panel would show a source the member can no longer open, or
accept a malformed page.

## What it is responsible for

Check both accepted and malformed messages. Supply stale private text and
links to confirm that the checked output discards them.

## Main files

[Read tests](memory-reads.test.ts) cover collections, pages, sources,
removal notices and the temporary delay while permissions take effect.
[Wire examples](read-values.test.ts) exercise all scope and fact kinds and
check that an unavailable source loses its previous link and label.

## How it connects

Contributors run the examples directly against the reply checks, without a running service
or member account.

The tests run the [validators](../src/reads.ts) with independent messages.
No running service or member account is needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/reads/test` at the root.
