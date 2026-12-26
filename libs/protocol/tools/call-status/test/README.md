# Call status examples

Keep a saved permit visible when no outcome was recorded.

## What it is responsible for

Check each evidence value and refuse extra fields that could disclose private data.

## Main files

[Call examples](original-call.test.ts) cover both direct and adapter observations.

## How it connects

Vitest passes independent replies to the [status check](../src/original-call.ts).
The test needs no gateway, agent or tool.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/call-status/test` at the root.
