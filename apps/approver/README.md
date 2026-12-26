# Approver

## What this is

Private permission checks for Agent Gateway. A request
identifies the computer, the member and the work the agent wants to do.
The response tells the gateway whether it may proceed.

## Where it fits

The [current launcher](../../infra/dev-stack/private-services.ts) runs Approver
in the same process as the budget writer. [Models](../../libs/models/main/README.md)
checks permissions and spending. The [budget leader](../server/src/models-main.ts)
supplies the writer and starts the gateway after the listener is ready.

```mermaid
flowchart LR
  gateway["Agent Gateway"] -->|Check a request or account reference| listener["Approver"]
  listener -->|Issue a tool permit| gateway
  listener -->|Check the turn and policy| handler["Models"]
  handler -->|Check available funds| writer["Budget writer"]
```

Server sends [signed commands](../agent-gateway/src/commands/README.md)
to Agent Gateway. Approver rejects those paths. Ops sends saved event references
to Budget and Agent Gateway. The [deployment plan](../../ARCHITECTURE.md#application-responsibilities)
keeps policy changes with Admin API. The gateway and Approver
still need to handle single-use permissions across replicas before that split.

## What it is responsible for

For a [personal key check](src/personal-key.ts), read the saved registration
and the member's grant. A change to the registration or an access grant during
address lookup cancels the check, even if someone restores the previous setting.
Return only the approved destination, tool, catalogue
digest and a way to confirm access. The key stays with Gateway.
The [separate listener](src/approval.ts) lets tests exercise this check
over a private TLS connection. It returns a digest of the saved destination
and review so Gateway must read the address from the same registration.

Open the loopback port, install the [request handler](../../libs/models/main/src/decision.ts)
and close connections during shutdown. The caller supplies the existing
writer. Starting another writer could allow two charges for the same request.
An approved tool request goes back to [Agent Gateway](../agent-gateway/README.md).
Approver has no route for using the permit.

## Processes it handles

1. Wait for the operating system to bind the requested port.
2. Give the private address to the gateway. Check each request against the current policy.
3. Disconnect outstanding requests when the owner closes the listener.

## How to run or test it

Start the [development stack](../../infra/dev-stack/README.md) for the whole
service. The socket test uses a temporary local port and an in-memory event store.

```sh
nice -n 10 npm run typecheck -w apps/approver
nice -n 10 npx vitest run apps/approver/test/decision-listener.test.ts
```

## Folders

- [Private listener](src/README.md)
- [Socket tests](test/README.md)

## Where to read more

See the [listener contract](README.robot.md) and the
[permission checks](../../libs/models/main/src/admission/README.md).
