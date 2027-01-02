# Turn endings and write order

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Stopping a turn](../README.md) › Turn endings and write order

**Implementing turn checks and priority**

Receive a save operation → **Wait for earlier writes** → Run the save

A Stop request and a Computer report can both need saving at the same time. The code here
decides which save runs next, with a separate order for each store and conversation. It also
checks whether a chat can receive assistant reports, identifies refusals that must survive a
reconnect and matches an end record to its turn. The caller still chooses the conversation
and decides on access.

## What it is responsible for

Check a turn identifier on an end record and report whether it matches.
The caller selects the conversation and makes the access decision.
When saving a change, let Stop follow active writes and precede later reports.

## Main files

[Assistant sessions](agent-session.ts) check that an assistant can receive
reports for the saved chat. [Report refusals](report-rejected.ts) identify
errors that must survive a bridge reconnect.

[Turn endings](turn-end.ts) contains the event check and the small schema
that callers can extend when they need more turn fields.
[Write priority](write-priority.ts) tracks waiting Stop requests and active
reports separately for each store and conversation.

## How it connects

[Chat commands](../../writes/src/commands.ts) and
[Server reports](../../../../apps/server/src/chat/reports/reports.ts) supply the
operation to run once earlier writes have finished.

[Models](../../../models/decisions/activity/src/decision-activity.ts) supplies saved events
from a conversation. The check uses the [event envelope](../../../events/envelope/src/envelope.ts)
and Zod to read a turn identifier. [Computer reports](../../../events/conversations/reports/README.md)
names the events that confirm a reply ended.

## How to run or test it

Run `nice -n 10 npx vitest run libs/conversations/turns/test/`
from the root. See the [package guide](../README.md) for other checks.
