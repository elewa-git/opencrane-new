# Local event store settings

Give each test an isolated NATS server and temporary event data.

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

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/main/test/security.test.ts`
from the repository root with the local NATS test binary.
