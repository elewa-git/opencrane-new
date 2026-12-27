# Tool access examples

Check how the browser reads grants and follows a saved change.

## What it is responsible for

Keep the editor usable during a change and require current results for publication.

## Main files

[Access examples](tool-access.test.ts) cover the 100 grant limit, an old command,
a receipt for another resource and the characters allowed in an explanation link.

## How it connects

Run the [checks](../src/tool-access.ts) in memory. The [grant tests](../../../tools/facts/test/integration-facts.test.ts)
also compare grant states across tool and model settings.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/access/test` at the root.
