# Reading the end of a turn

A completed reply can belong to an earlier question in the same conversation.

## What it is responsible for

Check a turn identifier on an end record and report whether it matches.
The caller selects the conversation and makes the access decision.

## Main files

[Turn endings](turn-end.ts) contains the event check and the small schema
that callers can extend when they need more turn fields.

## How it connects

[Models](../../../models/main/src/decision-activity.ts) supplies saved events
from a conversation. The check uses the [event envelope](../../../events/envelope/src/envelope.ts)
and Zod to read a turn identifier. [Computer reports](../../../events/conversations/reports/README.md)
names the events that confirm a reply ended.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/main/test/approval-turn.test.ts`
from the root. See the [package guide](../README.md) for other checks.
