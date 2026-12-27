# Tool destinations and dispatch observations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool dispatch](../README.md) › Tool destinations and dispatch observations

**Using an approved tool**

Read the destination settings → **Match the service and connection** → Interpret the sending result

A wrong setting could direct an approved request to the wrong service. The host, port and
named connection are therefore checked first, and requests for the built-in Memory tool must
match its agreed settings. Gateway records and remote outcomes are then interpreted
separately.

## What it is responsible for

Accept a host and port for a named connection. Leave access checks and the
decision to send to the [dispatcher](../../../models/main/src/mcp-dispatch.ts).

## Main files

[Route](route.ts) names the private permit header and the fields used to
check a local destination. The local tool receives the revision and generation.
The gateway consumes the permit before contacting that tool.

[Memory](memory.ts) matches the built-in server and connection for both
permit checks and signed preparation at the bound local address.
It rejects redirects and checks the returned preparation before the access check.

[Observation](observation.ts) interprets gateway log lines and remote outcomes separately.

## How it connects

The dispatcher relies on these checks, and keeps responsibility for access and the decision
to send.

[Memory settings](../../../../apps/server/src/models/launch/models-memory.ts) use the same
[identifiers](../../../events/fields/src/ids.ts) as saved tool records.

### Business logic

```mermaid
flowchart TD
  decision{"Does Memory redirect the request?"} -->|Yes| yesPath["Stop the preparation"]
  decision -->|No| noPath["Check the returned preparation"]
```

- Memory requests must match the built-in server and connection at the agreed local address.
- Redirects are rejected, and the returned preparation is checked before the access check.
- The gateway uses up the permit before contacting the local tool, so a used permit does not
  prove that the request arrived.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
