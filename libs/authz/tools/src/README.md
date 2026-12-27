# Check access before a tool call

Stop a pending call when a record that granted access has changed.

## What it is responsible for

Decide whether intervening events affect a previous approval.

## Main files

[Tool positions](mcp-position.ts) checks a known range of admissions or
compares the saved position with the latest one.
[Approved positions](mcp-position.types.ts) keep the silo and stream name
with the last event considered at approval.

## How it connects

The [dispatcher](../../../models/main/src/mcp-dispatch.ts) supplies the
observed range. The [broker](../../../models/main/src/credential-broker.ts)
asks for the latest position. Both use the same silo’s event store.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
