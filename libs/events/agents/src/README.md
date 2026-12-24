# Reading assistant records

Check the data attached to an assistant change.

## What it is responsible for

Validate the recorded owner, settings and initial grants in memory.
Leave permissions and saving changes to the caller.

## Main files

- [kinds.ts](kinds.ts) names the personal and shared assistants recognised by readers.
- [assistant.ts](assistant.ts) checks creation and settings changes.
- [assistant-grant.ts](assistant-grant.ts) checks each initial model or tool server grant.

## How it connects

The [registry](../../main/src/registry.ts) uses these checks with the shared
[identifier rules](../../fields/README.md) and
[assistant kinds](kinds.ts).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/agents/test` from the repository root.
