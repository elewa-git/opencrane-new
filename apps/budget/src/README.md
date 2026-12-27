# Budget startup

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Budget](../README.md) › Budget startup

**Controlling AI spending**

Take the database lease → **Replay events and start the writer** → Accept spending changes

OpenCrane sets limits on AI spending. Two writers changing the same totals at once could
leave the record wrong. Budget waits for a database lease, which allows one writer at a
time. It then replays the saved events before that writer starts.

## What it is responsible for

Keep the lease from the first replay read through the final service shutdown.
Leave all changes to spending and limits to the event writer.

## Main files

[main.ts](main.ts) supplies one writer, its locked connection and a
[local usage check](usage/poll.ts) after replay. The caller decides when to
run the check. The command process never reads usage.

[command-main.ts](command-main.ts) runs the spending listener in a separate
process for the local tests. [Settings and lease checks](command/README.md)
keep it on the test services and stop it when the connection fails.

[commands.ts](commands.ts) binds spending changes to the existing writer
and lease through [these settings](commands.types.ts). The installed Gateway
receives the operation directly. Tests also use the private listener.
Supply the installation namespace when testing a DNS-only certificate.
The listener always stays on loopback.

[The usage listener](usage/README.md) uses its own test port and certificate.
It sends provider reports to the same leased writer that handles local usage.

[settlement.ts](settlement.ts) listens for saved event references on a private port.
Its test connection verifies the dispatcher certificate and checks the locked
session before applying each reference. Both connections drain accepted work.

## How it connects

The private launcher chooses which services run while Budget holds the lease, and the Models
area handles the money.

[Models](../../../libs/models/main/src/budgets/actor.ts) handles the money.
The [private launcher](../../../infra/dev-stack/private-services.ts) chooses
which services run while Budget holds the lease.

### Business logic

```mermaid
flowchart TD
  decision{"Lease held?"} -->|Yes| yesPath["Start the writer"]
  decision -->|No| noPath["Writer stays off"]
```

- The lease stays held from the first replay read until the last service has shut down.
- Only the event writer may change spending or limits.
- The test connection checks the dispatcher's certificate and the locked database session
  before applying each saved event reference.
- Work that has already been accepted finishes before shutdown.

## How to run or test it

Run `nice -n 10 npm run typecheck -w apps/budget` from the repository root.
