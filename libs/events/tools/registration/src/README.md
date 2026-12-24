# Registered tool sources

Read the source attached to a tool server when it was added.

## What it is responsible for

Keep the source names used in the event log and catalogue in agreement.

## Main files

[source.types.ts](source.types.ts) lists the saved values and derives their type.

## How it connects

The [registration checks](../../../main/src/data.ts) and
[catalogue projection](../../../../projections/main/src/mcp-catalogue.ts)
import these values directly.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-registration`.
