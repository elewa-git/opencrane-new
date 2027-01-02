# Private gateway connections

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Agent Gateway](../README.md) › Private gateway connections

**Letting an assistant visit an outside site**

Approve one destination → **Open a private local connection** → Check the destination address

An assistant with permission to visit an outside site needs a way to reach it without
opening a general route to the internet. Agent Gateway gives it a temporary local connection
to that one destination. Programs on other machines cannot use the connection.

## What it is responsible for

Start the reviewed gateway program and return control to the budget leader
when both ports accept traffic. For a permitted connection to an outside site,
open a private TCP port on the loopback address. Local processes can reach
that port. A process on another machine cannot. The port carries one
permitted connection and stays reserved until the permit expires.

## Main files

[The credentials folder](credentials/README.md) handles verification over a
dedicated TLS connection and prepares the reader for approved tool calls.

[main.ts](main.ts) starts the process after Models verifies the executable.
[Commands](commands/README.md) accepts signed requests from Server on a separate port.
[Usage](usage/README.md) keeps one report file and read position for the active writer.
[private-http.ts](private-http.ts) opens a loopback socket and waits for accepted work at shutdown.
[maintenance-listener.ts](maintenance-listener.ts) accepts saved night references
from the dispatcher. It waits for active writes before releasing the writer lease.
[tool-listener.ts](tool-listener.ts) accepts tool permits on a private HTTP port.
It also binds the installed Memory route before Approver signs the preparation.
For a personal tool it lets Approver check sign-in settings or request renewal.
The listener keeps the operation that reads the credential for delivery.
[Discovery](discovery/README.md) checks registered tool descriptions on a separate,
in-memory route that no browser or Computer can reach.
The [page check](discovery/approval.ts) waits for a matching decision from
Approver before DNS. This route cannot issue a permission or serve signing keys.
[Relay startup](relay-listener.ts) recovers saved receipts once under the
budget lease and watches for cancellation. Each listener asks the operating
system for a free local port and returns its address only after it opens.
Shutdown releases the ports and waits briefly for the last receipts.

[Catalogue refresh](discovery/remote-catalogue-watch.ts) checks the approved tool lists
under the same lease as the gateway process.

[Website permissions](permissions/README.md) are connected only by the
Admin API tests. They do not share a listener with other approval requests.

## How it connects

Models checks the permit, then passes the connection to Isolation, which checks the
destination before traffic continues.

[The current private launcher](../../../infra/dev-stack/private-services.ts) supplies the listener to
[Models](../../../libs/isolation/network/relay/src/egress-relay.ts).
Models checks the permit and passes the incoming connection to
[Isolation](../../../libs/isolation/README.md) for destination checks.
The public HTTP server never opens a connection on an assistant's behalf here.

### Business logic

```mermaid
flowchart TD
  decision{"Does the permit allow this connection?"} -->|Yes| yesPath["Pass it on for destination checks"]
  decision -->|No| noPath["Refuse the connection"]
```

- Each port carries one permitted connection and stays reserved until its permit expires.
- A separate check of tool descriptions waits for Approver's matching decision before
  looking up the tool server's address.
- Shutdown releases the ports and waits briefly for the last receipts, while saved receipts
  are recovered at the next start.

## How to run or test it

Run the [local connection test](../test/relay-listener.test.ts) from the root.

```sh
nice -n 10 npx vitest run apps/agent-gateway/test
```
