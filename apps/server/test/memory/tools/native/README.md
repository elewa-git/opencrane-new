# Built-in tools for a private turn

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Private Memory tools](../README.md) › Built-in tools for a private turn

**Offering Memory tools to a personal assistant**

Confirm the private turn → **Match the tool to its review** → Offer it to the requester

A personal assistant should offer only the Memory tools that were reviewed and that its
requester may use. These tests compare each tool with the saved catalogue and check its
advertised input without running it. A failure could mean that an altered tool is offered,
or that access lost while the catalogue was being read goes unnoticed.

## What it is responsible for

Require an active private turn, a matching caller and permission for the member and
assistant. Recheck those conditions after reading the catalogue. Verify the advertised
input against the parser without executing a tool.

## Main files

- [Recall](personal-recall-tools.test.ts) checks a read offer and its size limit.
- [Remember](personal-remember-tools.test.ts) checks which facts a member can save.
- [Correct](personal-correct-tools.test.ts) binds an edit to the expected revision.
- [Forget](personal-forget-tools.test.ts) identifies the exact fact to withdraw.
- [Private turn](private-turn.ts) registers a caller and binds a reviewed tool
  to a fresh turn. It releases the caller when the test ends.
- [Examples](../native-examples.ts) name the expected catalogue fields, evidence and changes
  to the registered caller.

## How it connects

The tool offer builder checks the turn, permissions and recorded installation evidence.
These tests examine its offers locally, while the wider private tool tests also cover
delivery through the Gateway.

The [tool offer builder](../../../../../../libs/tools/offers/README.md) checks the
turn, permissions and recorded installation evidence. These tests keep the catalogue
local. [Private Memory tools](../README.md) also cover delivery through the Gateway.

## How to run or test it

Run the tests from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/tools/native
```
