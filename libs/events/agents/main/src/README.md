# Reading assistant records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Agent event checks](../../README.md) › [Assistant records](../README.md) › Reading assistant records

**Validating assistant change records**

Receive an assistant record → **Run the check for its event** → Return the checked fields

Anyone reading an assistant's history needs to know who owns it, what access it started with
and which settings changed. The code here checks those details in memory. It also reads the
smaller set of identity details needed for a session. The calling application remains
responsible for permissions and for saving changes.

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
