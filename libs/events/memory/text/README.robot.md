# Memory text contract

## Input

Import `memoryTextSchema` from `@opencrane/events-memory-text`.
Supply a string of 1 to 4,096 UTF-8 bytes. Empty strings fail. A tab
or line feed is allowed. Other codes below 32, including a carriage return,
are refused. A lone surrogate fails the UTF-8 round trip. A leading byte
order mark stays in the string.

## Use

Zod checks the input in memory without trimming or rewriting it. Each caller
checks its own narrower limits and permissions. The [Computer recipe](../../../../apps/computer/Dockerfile)
copies just this package's manifest, licence and text validator. Loading it
does not load the registry or a Memory service.

## Verification

[Projection tests](../../../projections/memory/key-custody/test/memory-keys.test.ts) exercise the
control characters. The [isolated image test](../../../../apps/computer/test/installation/record-id-runtime.test.ts)
imports the selected files without the repository's other event modules.
