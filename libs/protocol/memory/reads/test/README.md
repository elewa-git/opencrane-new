# Memory reply examples

These examples describe the values a reader receives when access changes.

## What it is responsible for

Check both accepted and malformed messages. Supply stale private text and
links to confirm that the checked output discards them.

## Main files

[Read tests](memory-reads.test.ts) cover collections, pages, sources,
removal notices and the temporary delay while permissions take effect.
[Wire examples](read-values.test.ts) exercise all scope and fact kinds and
check that an unavailable source loses its previous link and label.

## How it connects

The tests run the [validators](../src/reads.ts) with independent messages.
No running service or member account is needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/memory/reads/test` at the root.
