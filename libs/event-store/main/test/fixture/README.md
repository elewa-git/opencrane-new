# Local event store settings

Give each test an isolated NATS server and temporary event data.

## What it is responsible for

Keep the decision to share test certificates separate from creating a
stream and choosing the event store's clock.

## Main files

[Fixture settings](options.types.ts) describe those choices. An optional
[Budget user](budget.ts) gets a fresh certificate and private NATS key.
[Event Store](../../src/budget-role.ts) restricts its writes to one silo's
budget events. The ordinary command user can still read them for backup
and replay. It cannot publish a budget event or receive a writer reply.

## How it connects

The [test helper](../testing.ts) uses these settings to start the local
NATS binary. Only the temporary copy of the server configuration can
receive the Budget entry. Installed services use their own configuration.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/main/test/security.test.ts`
from the repository root with the local NATS test binary.
