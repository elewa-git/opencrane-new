# Local event store settings

Give each test an isolated NATS server and temporary event data.

## What it is responsible for

Keep the decision to share test certificates separate from creating a
stream and choosing the event store's clock.

## Main files

[Fixture settings](options.types.ts) describe those choices.

## How it connects

The [test helper](../testing.ts) uses these settings to start the local
NATS binary. Installed services use their own event store configuration.

## How to run or test it

Run `nice -n 10 npx vitest run libs/event-store/main/test/security.test.ts`
from the repository root with the local NATS test binary.
