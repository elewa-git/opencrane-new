# Assistant evidence examples

Check that an assistant can cite only the facts received in its turn.

## What it is responsible for

Reject a different requester, inactive turn, missing fact, later edit or
repeated reference. Keep the supplied list intact after a valid correction.

## Main files

[Evidence tests](evidence.test.ts) cover saves, corrections and deletions.

## How it connects

These examples supply [the evidence check](../src/evidence.ts) with a
saved turn and signed request fields. [Server checks](../../../../apps/server/test/memory/mcp/README.md)
also exercise requests through the running service.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/agent-evidence/test
```
