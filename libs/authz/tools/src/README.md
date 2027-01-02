# Check access before a tool call

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Tool access after approval](../README.md) › Check access before a tool call

**Checking changes since approval**

Receive the approved position → **Compare later events** → Accept or refuse the position

A tool call may wait after approval, and the records that allowed it can change in that
time. The code here takes the last event considered at approval and checks what was saved
afterwards. Other calls starting on the same server are acceptable, but a change to the
policy or a grant is not.

## What it is responsible for

Decide whether intervening events affect a previous approval.

## Main files

[Tool positions](mcp-position.ts) checks a known range of admissions or
compares the saved position with the latest one.
[Approved positions](mcp-position.types.ts) keep the silo and stream name
with the last event considered at approval.

## How it connects

The [dispatcher](../../../tools/mcp/sender/src/mcp-dispatch.ts) supplies the
observed range. The [broker](../../../tools/credentials/broker/src/credential-broker.ts)
asks for the latest position. Both use the same silo’s event store.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
