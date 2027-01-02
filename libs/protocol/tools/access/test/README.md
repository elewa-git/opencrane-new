# Tool access examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool access](../README.md) › Tool access examples

**Publishing a tool server**

Prepare a sample grant → **Test the access reply** → Compare editing and publication

An editor should stay usable while a grant is changing, but publication needs current
results. These examples test both situations. A failure could mean that the editor rejects a
valid pending change, or that a receipt for another resource is mistaken for the right one.

## What it is responsible for

Keep the editor usable during a change and require current results for publication.

## Main files

[Access examples](tool-access.test.ts) cover the 100 grant limit, an old command,
a receipt for another resource and the characters allowed in an explanation link.

## How it connects

Developers run the examples in memory to check the 100 grant limit, old commands and
explanation links, while separate policy examples compare grant states across tool and model
settings.

Run the [checks](../src/tool-access.ts) in memory. The [grant tests](../../../tools/facts/test/integration-facts.test.ts)
also compare grant states across tool and model settings.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/access/test` at the root.
