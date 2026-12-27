# Standalone writer settings and lease

Allow a private spending listener to run in a disposable local installation.

## What it is responsible for

Check the supplied service addresses and writer credentials. Keep checking
the database connection that holds the lease. Leave replay and changes to
the running writer.

## Main files

[Settings](settings.ts) require local services, a dedicated certificate
and public signature verification keys. The writer must use its
[own NATS identity](../../../../libs/event-store/main/test/fixture/README.md). [The lease check](lease.ts)
checks the installed writer before each poll. Later checks on the same session
use the command deadline. [The private
listener](listener.ts) waits for accepted requests before closing the
connection and releasing the lease.

## How it connects

[The command process](../command-main.ts) checks the settings before asking
PostgreSQL for the lease. The process and [the listener](../commands.ts)
check the same session. A new pool connection cannot replace it.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test` with Docker and the local
NATS test binary. See the [process settings](../../README.robot.md#isolated-writer-process).
