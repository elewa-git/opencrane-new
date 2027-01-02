# Checking one saved Memory record

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Memory event checks](../../README.md) › [Memory references for a private turn](../README.md) › Checking one saved Memory record

**Tracking facts in private chats**

Read one saved turn record → **Check shared fields and action** → Caller checks order and permission

A private turn can record that facts were prepared, delivered or withdrawn, or that the turn
ended. This source folder checks one such record at a time and defines the actions, delivery
kinds and withdrawal reasons it may contain. A valid record does not prove that events
happened in the right order or that access is still allowed, so the caller checks both.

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

<details>
<summary>Technical details</summary>

The [turn record contract](../README.md) validates a single event.

</details>

## How to run or test it

Use the [registry tests](../README.robot.md#tests) to check valid and malformed records.
