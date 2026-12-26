# Examples of saved assistant records

Keep earlier creation records readable and reject unsupported fields.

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
