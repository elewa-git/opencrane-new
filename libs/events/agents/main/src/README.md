# Reading assistant records

Check the data attached to an assistant change.

## What it is responsible for

Validate the recorded owner, settings and initial grants in memory.
Leave permissions and saving changes to the caller.

## Main files

- [kinds.ts](kinds.ts) names assistant kinds and the resources a grant can cover.
- [assistant.ts](assistant.ts) checks creation, session identity and settings changes.
- [assistant.types.ts](assistant.types.ts) describes the identity read for a session.
- [assistant-grant.ts](assistant-grant.ts) checks each initial model or tool server grant.

## How it connects

The [registry](../../../main/src/registry.ts) uses these checks with the shared
[record identifiers](../../../fields/README.md),
[provider model identifiers](../../../models/providers/src/ids.ts) and
[assistant kinds](kinds.ts).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/agents/main/test` from the repository root.
