# Tool publication examples

These checks protect the evidence Web uses to show that a tool is ready.

## What it is responsible for

Check that a pending change names a usable reference and a ready reply
contains the details of the published configuration.

## Main files

[Publication tests](tool-publication.test.ts) compare ordinary updates
with first publication, where the saved policy must identify the command.
They reject stale reviews and future observations. Commands cannot name
a reviewer or claim an invalid revision or position.

## How it connects

The examples pass a [saved policy](../../../main/src/integrations.ts)
to the [publication checks](../src/tool-publication.ts) in memory.
[Web tests](../../../../../apps/web/src/app/features/tools/integrations/review/checks/publication-ready.spec.ts)
cover mismatched receipts and replies that arrive late.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/publication/test`
from the repository root. No database or tool server is required.
