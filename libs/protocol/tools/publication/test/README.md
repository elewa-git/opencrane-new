# Tool publication examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool publication](../README.md) › Tool publication examples

**Making a reviewed tool available**

Supply a saved policy → **Test the publication evidence** → Confirm when Web may show ready

Web should show a tool as ready only when the evidence supports it. These examples cover
first publication, ordinary updates, stale reviews and observations dated in the future.
They also reject commands that name a reviewer or claim an invalid position.

## What it is responsible for

Check that a pending change names a usable reference and a ready reply
contains the details of the published configuration.

## Main files

[Publication tests](tool-publication.test.ts) compare ordinary updates
with first publication, where the saved policy must identify the command.
They reject stale reviews and future observations. Commands cannot name
a reviewer or claim an invalid revision or position.

## How it connects

The tests check a saved policy in memory, while separate Web tests cover late replies, and a
failure here could mean that an administrator is told a tool is ready without valid
evidence.

The examples pass a [saved policy](../../policy/src/integrations.ts)
to the [publication checks](../src/tool-publication.ts) in memory.
[Web tests](../../../../../apps/web/src/app/features/tools/integrations/review/checks/publication-ready.spec.ts)
cover mismatched receipts and replies that arrive late.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/publication/test`
from the repository root. No database or tool server is required.
