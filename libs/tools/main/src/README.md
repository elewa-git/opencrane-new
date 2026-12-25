# Tool preparation

Follow a reviewed tool from the admin's catalogue to a member's chat.

## What it is responsible for

Prepare the member’s accounts before a call. The [Models library](../../../models/README.md)
checks the member's permission when the assistant actually calls the tool.

## Main files

- [index.ts](index.ts) lists the account operations in `@opencrane/tools`.
- [Catalogue](../../catalogue/README.md) covers discovery, publication and instance stops.
- [Accounts](../../accounts/README.md) explains why a tool may disappear from one turn.

## How it connects

The [gateway](../../../../apps/agent-gateway/src/discovery/install-worker.ts) asks for
tool descriptions. [Ops](../../../../apps/ops/src/worker.ts) registers the job that
turns a saved publication into a request for new gateway settings.
The worker imports that job from [Catalogue](../../catalogue/README.robot.md#direct-imports).

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/tools/main` from the repository root.
