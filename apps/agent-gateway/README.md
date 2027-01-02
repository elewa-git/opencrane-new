# Agent Gateway

[OpenCrane](../../README.md) › [Applications](../README.md) › Agent Gateway

**Connecting assistants to approved services**

Receive an assistant request → **Check that it is allowed** → Connect and return the result

## What this is

Assistants sometimes need a tool or an outside website to finish their work. Agent Gateway
checks that each request is allowed before it leaves. When an approved call needs a saved
key, the gateway adds the key itself instead of giving it to the assistant.

## Where it fits

Assistants send tool calls and private web connections through this gateway, while Server
and the background workers send it checks and administrative updates.

```mermaid
flowchart LR
  agent["Agent on a Computer"] -->|Request a connection| gateway["Agent Gateway"]
  dispatcher["Ops dispatcher"] -->|Saved scope and night| gateway
  server["Server"] -->|Signed commands| gateway
  server -->|Separate TLS socket for a key check| gateway
  gateway -->|Check a turn, personal reference or catalogue page| approver["Approver"]
  gateway -.->|Check website changes in tests| approver
  approver -->|Check personal sign-in| gateway
  events["Silo event log"] -->|Registration| gateway
  gateway -->|Relay receipt, startup refusal or catalogue update| events
  gateway -->|Signed preparation| memory["Silo Memory"]
  gateway -->|Check the relay destination| isolation["Isolation"]
```

### Business logic

- A tool permit is used up when the first upload starts, even if that upload is interrupted.
- Only the exact content approved for a tool call can reach that tool.
- Before opening a web connection, the gateway has the permit and the destination checked.
- If a site takes too long to prove its identity during a personal key check, the gateway
  cancels before sending the key.

<details>
<summary>Technical details</summary>

The [private launcher](../../infra/dev-stack/private-services.ts) supplies the
gateway, catalogue monitor and [relay startup](src/relay-listener.ts) to the
[models process](../server/src/models-main.ts). This app recovers saved
connection receipts before it can accept permits for new relay ports.
After [Budget](../budget/README.md) starts the writer and the process starts
Approver, [this app](src/main.ts) starts the reviewed gateway program as a child
process. The process stops both before Budget releases its lease.
The [deployment plan](../../ARCHITECTURE.md#application-responsibilities)
describes the remaining work to run the gateway in a separate Pod.



The [website permission tests](src/permissions/README.md) connect Admin API to a
read-only Approver operation. Gateway checks the silo and the reply to that
specific request. Only the test installation starts this separate HTTPS listener.

</details>

## What it is responsible for

Keep [personal key checks](src/credentials/README.md) on a dedicated encrypted socket.
The listener accepts only this installation’s Server certificate and refuses
a caller-supplied tool name or destination. Approver checks the saved grant.
The [verification agent](../../libs/agents/personal/verification/README.md)
requests the approved tool once. Only Gateway adds the key to the outgoing request.
If the site takes too long to verify its identity over TLS, Gateway cancels
the request before sending the key. Server receives just the account identifier.
On developer stacks the launcher supplies the permission check directly.
The packaged launcher requires a [private approval client](src/credentials/approval.ts).
Gateway checks the saved reference with Approver over mutual TLS, then reads
the address from the same registration. A failed exchange cancels the request.

[Personal dispatch](src/credentials/personal-dispatch.ts) prepares a separate
reader for approved tool calls. Server starts the listeners without receiving
that reader. Server keeps the forms and saves the key.
Without access to the saved credential store, personal dispatch stays disabled.

Start the gateway only after [Models](../../libs/models/gateway/runtime/src/gateway-process.infra.ts)
checks its executable and writes the approved routes. The
[usage reader](src/usage/reader.ts) sends complete reports to the
budget writer. It remembers where to resume if a report fails and checks
the final line when the child stops.

For an outside connection, open a temporary port and hand the socket to
[Models](../../libs/isolation/network/relay/src/egress-relay.ts). Models checks
that the permit is still valid and asks [Isolation](../../libs/isolation/README.md)
to check the destination. Knowing a port number alone grants no access.

The [command listener](src/commands/README.md) accepts signed budget changes,
provider checks, personal plan requests and child starts from Server.
It receives one function per operation. Each owner keeps its settings and
checks the caller’s authority before acting. A paid provider test goes
through the [verification agent](../../libs/agents/verification/README.md).
In tests a [private client](src/commands/budget.ts) sends the signed spending
change to Budget once. A lost reply leaves Server to check the original command.
The [usage client](src/usage/client.ts) tests a different private connection.
It waits for the writer to confirm one permit before reading the next report.

The [nightly listener](src/maintenance-listener.ts) accepts only a saved scope
and night from the dispatcher. Memory checks the original event and current
permissions before the budget writer can set an allowance. This starts no turn.

The [tool listener](src/tool-listener.ts) gives Approver the operations for
issuing a permit. For a personal account, Approver can also ask for the public
sign-in settings and request a renewal. Gateway reads the key for delivery
only after approval. Gateway spends the permit when the first upload starts. Even an
interrupted upload uses the permit. Only the exact bytes approved for that
request can reach the tool. The listener checks spending
with the current writer before a call leaves the silo. It cannot change a
limit or settle a model charge through that check. For a Memory request the
gateway first binds the installed destination and sends the signed
[preparation](../../libs/tools/dispatch/src/memory.ts) there. This lets
Memory load history before the short access check starts.

The [installation worker](src/discovery/README.md) reads registrations from the
silo event log. For a hosted tool it asks [Tools](../../libs/tools/credentials/startup/README.md)
to check the declared credentials before proceeding. For a remote service
it checks the registered address and saves the list for review.
The [refresh worker](src/discovery/remote-catalogue-watch.ts) checks the list
again while the budget leader holds its lease. A changed list puts calls on
hold until the new description has been reviewed.
The [catalogue agent](../../libs/agents/catalogue/README.md) asks for each page.
Before looking up a remote address, Gateway needs a fresh decision from
[Approver](../approver/src/permissions/catalogue.ts) for that registration and
policy revision. Server reads the result from the log. Discovery cannot run a tool.

## Processes it handles

1. Recover saved relay receipts. Start the gateway and check both the readiness port
   and the port that accepts requests.
2. Give the relay a private address for a permitted connection. Reserve the port until expiry.
3. Close relays and finish saving receipts and usage reports before releasing the budget lease.
   Report a failed shutdown if the last usage report could not be saved.

## How to run or test it

The socket tests use temporary local ports and a local NATS fixture.
The startup tests need the
[reviewed gateway binary](../../spikes/s0-2-gateway/scripts/fetch-tools.sh).
Run the commands from the root. No provider credentials are needed.

```sh
nice -n 10 npm run typecheck -w apps/agent-gateway
nice -n 10 npx vitest run apps/agent-gateway/test
```

## Folders

- [Gateway startup and local connections](src/README.md)
- [Process and socket checks](test/README.md)

## Where to read more

The [listener contract](README.robot.md) describes failures and shutdown.
The [gateway diagram](../../ARCHITECTURE.md#agent-gateway-and-approver)
shows where permission checks belong across the five services.
