# Changes to permission during a private turn

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Changes made through Memory tools](../README.md) › Changes to permission during a private turn

**Protecting private answers when access changes**

Start a private turn → **Confirm whether access has ended** → Keep or clear the private reply

When a member loses access, the Computer should clear private replies it may no longer keep.
A slow permission service is different, since a delay does not prove that access has ended.
If these tests fail, a completed answer could be erased during an outage, or a new
credential could be issued while permission is unknown.

## What it is responsible for

Require evidence before stopping a running turn or erasing a completed answer.
Withhold a new credential when the current permission cannot be established.

## Main files

- [Access](access.test.ts) removes membership and grants while private work is
  running or has just finished.
- [Availability](availability.test.ts) separates outages, delayed receipts
  and competing writes from a saved denial.
- [Recall](recall.test.ts) holds back private input and credentials while
  the Computer discovers its tools or renews the turn.

## How it connects

Server sends its decision to the Computer over a live connection, and the tests compare that
decision with the messages the Computer can replay.

The [running turn](../../../support/memory/delivery/polling/README.md) connects
Server to the Computer over a WebSocket. The tests compare the permission decision
with the messages the Computer can replay. The [polling tests](../polling/README.md)
also check which turn receives the stop.

## How to run or test it

Prepare the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/access
```
