# Tool destinations and dispatch observations

Check the settings that pick the receiving service.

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

[Memory settings](../../../../apps/server/src/models/launch/models-memory.ts) use the same
[identifiers](../../../events/fields/src/ids.ts) as saved tool records.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
