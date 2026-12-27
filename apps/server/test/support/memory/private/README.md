# Personal plan fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Personal plan fixtures

**Checking Memory on a personal plan**

Sign in a member with a personal plan → **Ask the assistant to recall one saved fact** → Remove the grant and check access again

A member using a personal subscription may want their assistant to recall a saved fact. This
fixture uses a scripted model to request one exact fact and answer with the returned text,
while real services handle delivery and permissions. A failure could mean that the fact did
not reach the reply, or that access continued after the grant was removed.

## What it is responsible for

Use a scripted model so the personal plan test can inspect the requested tool and the answer returned
from a saved fact. Keep tool delivery and permission checks on the real services.

Separate shared checks cover whether a private Memory tool may be offered, and stop at the
offer. The [native offer tests](../../../memory/tools/native/README.md) call them and set
their own expected messages.

## Main files

- [private-plan-memory.ts](private-plan-memory.ts) prepares the fact, grants and signed private turn.
- [private-recall-provider.ts](private-recall-provider.ts) requests one fact and answers with the returned text.
- [offer-checks.ts](offer-checks.ts) changes the caller, access or reviewed details behind an offer.
- [write-checks.ts](write-checks.ts) rechecks installation evidence around reads, confirms that an offer writes nothing and prepares requests for the parser only.

## How it connects

The personal plan tests combine this scripted conversation with a signed-in member and a
temporary key directory.

[Private plan chats](../../models/private-plan-chats.ts) supplies the signed-in member.
[Delivery fixtures](../delivery/README.md) supply the temporary key directory.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans/personal-plan-memory-gateway.test.ts`.
