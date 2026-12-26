# Personal plan fixtures

Exercise exact Recall in a personal subscription and check access after a grant is removed.

## What it is responsible for

Use a scripted model so the test can inspect the requested tool and the answer returned
from a saved fact. Keep tool delivery and permission checks on the real services.

## Main files

- [private-plan-memory.ts](private-plan-memory.ts) prepares the fact, grants and signed private turn.
- [private-recall-provider.ts](private-recall-provider.ts) requests one fact and answers with the returned text.

## How it connects

[Private plan chats](../../models/private-plan-chats.ts) supplies the signed-in member.
[Delivery fixtures](../delivery/README.md) supply the temporary key directory.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans/personal-plan-memory-gateway.test.ts`.
