# Budget startup

Start a writer only while this silo holds its database lease.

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

[Models](../../../libs/models/main/src/budgets/actor.ts) handles the money.
The [private launcher](../../../infra/dev-stack/private-services.ts) chooses
which services run while Budget holds the lease.

## How to run or test it

Run `nice -n 10 npm run typecheck -w apps/budget` from the repository root.
