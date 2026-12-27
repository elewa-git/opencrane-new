# Local event store settings

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Event Store](../../../README.md) › [Event store](../../README.md) › [Event storage tests](../README.md) › Local event store settings

**Setting up a separate test event server**

Choose the test settings → **Start a temporary server** → Check who can write

A test needs its own event server so that leftover data cannot affect the result. These
settings choose the clock, the certificates and any extra users before that server starts. A
mistake here could make a permission test pass or fail for the wrong reason.

## What it is responsible for

Keep the decision to share test certificates separate from creating a
stream and choosing the event store's clock.

## Main files

[Fixture settings](options.types.ts) describe those choices. An optional
[Budget profile](budget.ts) creates two users with separate certificates and
private NATS keys. [Event Store](../../src/budget-role.ts) lets one user save
budget events for one silo. The other can create the event log or restore it
from a backup. The ordinary command user can still read the log for backup and
replay. It cannot publish a budget event, restore the log or receive private replies.

## How it connects

The [test helper](../testing.ts) uses these settings to start the local
NATS binary. Only the temporary copy of the server configuration can
receive the two users. Installed services use their own configuration.

### Business logic

- With the optional budget profile, one user saves budget events and another creates or
  restores the log.
- The ordinary command user can read the log for backup and replay, but cannot publish
  budget events, restore the log or receive private replies.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/main/test/security.test.ts`
from the repository root with the local NATS test binary.
