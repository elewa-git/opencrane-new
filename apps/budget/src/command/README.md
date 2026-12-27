# Standalone writer settings and lease

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Budget](../../README.md) › [Budget startup](../README.md) › Standalone writer settings and lease

**Testing spending controls locally**

Check the local settings → **Take and watch the lease** → Accept private spending requests

Developers need to try spending changes safely in a disposable local installation. These
checks confirm the service addresses and writer credentials before startup, then keep
watching the database connection that holds the lease.

## What it is responsible for

Check the supplied service addresses and writer credentials. Keep checking
the database connection that holds the lease. Leave replay and changes to
the running writer.

## Main files

[Settings](settings.ts) require local services, a dedicated certificate
and public signature verification keys. The writer must use its
[own NATS identity](../../../../tests/fixtures/nats-network/test/fixture/README.md). [The lease check](lease.ts)
checks the installed writer before each poll. Later checks on the same session
use the command deadline. [The private
listener](listener.ts) waits for accepted requests before closing the
connection and releasing the lease.

## How it connects

The command process checks its settings before asking PostgreSQL for the lease, then shares
that same session with the private listener.

[The command process](../command-main.ts) checks the settings before asking
PostgreSQL for the lease. The process and [the listener](../commands.ts)
check the same session. A new pool connection cannot replace it.

### Business logic

- Startup requires local services, a dedicated certificate, public signature verification
  keys and the writer's own NATS identity.
- A new pool connection cannot replace the session that holds the lease.
- During shutdown, accepted requests finish before the connection closes and the lease is
  released.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test` with Docker and the local
NATS test binary. See the [process settings](../../README.robot.md#isolated-writer-process).
