# Decision event names

Readers and writers must agree on which rows describe a decision or a dispatch.

## What it is responsible for

Identify each kind of record. The registry checks the fields.

## Main files

[decision-event.ts](decision-event.ts) owns the names, routes and outcomes used in saved records.

## How it connects

The [registry](../../main/src/registry.ts) and [chat reader](../../../protocol/main/src/chat.ts)
import these values directly. This module needs no running service.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
