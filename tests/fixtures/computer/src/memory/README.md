# Private Memory test requests

Let Server, Computer and the native checks prepare the same reviewed Memory tools
for one private assistant turn and check how Codex discovers them.

## What it is responsible for

Supply example policy, identity and tool records. Keep the examples separate
from the production checks that decide which tools a caller may use. These
fixtures do not enable semantic Recall or change the saved facts.

## Main files

[Private catalogue](private-catalogue.ts) sets up a caller and its turn grant.
Its `privateToolOffer` helper lists the tools the Computer expects to discover.

[Memory MCP](mcp.ts) names the protocol version, discovery steps and tool calls
that these fixtures expect on the wire. Its helpers build requests and check that a
reply has named fields. The [call settings](mcp.types.ts) let a test try different
credentials, threads and call identifiers with the same arguments.

## How it connects

[Tool offers](../../../../../libs/tools/offers/README.md) check the prepared list.
The [Computer tests](../../../../../apps/computer/test/private/README.md) exercise
thread isolation, while Server tests check the grant and tool choices.

## How to run or test it

From the repository root, run each side with the same checkout.

```sh
nice -n 10 npx vitest run apps/server/test/private-memory-catalogue.test.ts
nice -n 10 npx vitest run apps/computer/test/private/private-thread-loads.test.ts
```
