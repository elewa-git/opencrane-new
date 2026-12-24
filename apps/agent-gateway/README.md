# Agent Gateway

## What this is

Private connections for approved requests from assistant computers.
For example, an assistant may have permission to visit one outside site.
The gateway needs a port where it can hand that connection to the code that
checks the permit and connects to the site.

## Where it fits

The [private launcher](../../infra/dev-stack/private-services.ts) supplies the
listener to the [budget leader](../server/src/models-main.ts). The leader still
starts the gateway program and Approver together. This package owns the local
socket. The [deployment plan](../../ARCHITECTURE.md#application-responsibilities)
describes the remaining work to run the gateway in a separate Pod.

```mermaid
flowchart LR
  agent["Agent on a Computer"] -->|Request a connection| gateway["Agent Gateway"]
  gateway -->|Check permission| approver["Approver"]
  gateway -->|Connect to the permitted port| listener["Local listener"]
  listener -->|Hand over the socket| relay["Models relay"]
  relay -->|Check the destination| isolation["Isolation"]
```

## What it is responsible for

Open a temporary port on this host and hand the incoming socket to
[Models](../../libs/models/main/src/admission/egress-relay.ts). Models checks
that the permit is still valid and asks [Isolation](../../libs/isolation/README.md)
to check the destination. Knowing a port number alone grants no access.

## Processes it handles

1. Wait for the operating system to choose a free local port.
2. Give the relay the address once the listener can accept connections.
3. Keep the port reserved until the relay releases it, even if a client disconnects.

## How to run or test it

The socket test opens a temporary port on the local machine. It needs no provider
or credentials. Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w apps/agent-gateway
nice -n 10 npx vitest run apps/agent-gateway/test
```

## Folders

- [Local connections](src/README.md)
- [Socket checks](test/README.md)

## Where to read more

The [listener contract](README.robot.md) describes failures and shutdown.
The [gateway diagram](../../ARCHITECTURE.md#agent-gateway-and-approver)
shows where permission checks belong across the five services.
