# Examples of saved assistant records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Agent event checks](../../README.md) › [Assistant records](../README.md) › Examples of saved assistant records

**Verifying assistant record compatibility**

Load fixed assistant examples → **Run public checks in memory** → Report any wrong result

This test folder checks fixed examples covering each accepted assistant kind, limits on
names and grants, settings updates and earlier creation records. A failure warns that older
assistant records could stop replaying cleanly or that unsupported fields could slip past
validation undetected.

## What it is responsible for

Use fixed examples to check each accepted assistant kind, the limits on
names and grants, and the settings a change can describe.

## Main files

[assistant.test.ts](assistant.test.ts) checks creation, each kind of grant and settings.

## How it connects

The examples use the [public checks](../src/README.md) in memory.
They need no running services.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/agents/main/test` from the repository root.
