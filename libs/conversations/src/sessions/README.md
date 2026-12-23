# Session context

Choose what the assistant receives from earlier messages.

## What it is responsible for

Keep earlier private messages with their requester and preserve the shared history
that was available when a turn started.

## Main files

- [private-context.ts](private-context.ts) excludes replies from turns that used Memory.
- [shared-context.ts](shared-context.ts) selects earlier exchanges in shared sessions.
- [public-id.ts](public-id.ts) reserves internal session IDs for workers.

## How it connects

The [server](../../../../apps/server/src/chat/README.md) supplies events from the
chosen conversation and the message starting the new turn.

## How to run or test it

Follow the [package checks](../../README.md#how-to-run-or-test-it).
