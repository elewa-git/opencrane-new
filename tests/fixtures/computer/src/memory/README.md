# Private Memory test requests

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Disposable Computer](../../README.md) › [Computer fixture source](../README.md) › Private Memory test requests

**Testing private Memory in a conversation**

Prepare a private turn → **Offer the reviewed Memory tools** → Check what the assistant discovers

A private assistant turn should find only the Memory tools it has been permitted to use.
These examples set up a caller, its permission for one turn and the expected tools. A
failure could mean that tools are missing or conversations are poorly isolated. The examples
do not enable semantic Recall or change saved facts.

## What it is responsible for

Supply example policy, identity and tool records. Keep the examples separate
from the production checks that decide which tools a caller may use. These
fixtures do not enable semantic Recall or change the saved facts.

## Main files

[Private catalogue](private-catalogue.ts) sets up a caller and its turn grant.
Its `privateToolOffer` helper lists the tools the Computer expects to discover.

[Memory MCP](mcp.ts) builds requests and checks that a reply has named fields.
The [call settings](mcp.types.ts) describe the expected discovery methods and
let tests try different credentials, threads and call identifiers with the same
arguments.

## How it connects

Computer tests use the examples to check separation between threads, while Server tests
check the permission and choice of tools.

[Tool offers](../../../../../libs/tools/offers/README.md) check the prepared list.
The [Computer tests](../../../../../apps/computer/test/private/README.md) exercise
thread isolation, while Server tests check the grant and tool choices.

## How to run or test it

From the repository root, run each side with the same checkout.

```sh
nice -n 10 npx vitest run apps/server/test/memory/tools/private-memory-catalogue.test.ts
nice -n 10 npx vitest run apps/computer/test/private/private-thread-loads.test.ts
```
