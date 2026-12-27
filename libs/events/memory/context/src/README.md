# Checking one saved Memory record

The [turn record contract](../README.md) validates a single event.

## What it is responsible for

Check the fields for preparation, delivery, withdrawal or the end of a turn.
The caller checks the sequence of events and current permission.

## Main files

[Memory context](memory-context.ts) checks the data and envelope. It also
defines an example for the event registry and a reader for saved JSON.
[Stored choices](values.ts) names the event, actions, deliveries and reasons.
[The record type](memory-context.types.ts) comes from the same data validator.

## How it connects

[Events](../../../main/README.md) registers the definition.
[Memory](../../../../memory/README.md) and [Conversations](../../../../conversations/README.md)
use the checker without loading the whole registry.

## How to run or test it

Use the [registry tests](../README.robot.md#tests) to check valid and malformed records.
