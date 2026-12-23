# Participation

A participant may read messages from the start of their current time in a conversation.

## What it is responsible for

Check the latest join, removal and close events. Keep earlier periods of access
separate when someone leaves and rejoins.

## Main files

- [participation.ts](participation.ts) checks membership and reads changes to the audience.

## How it connects

The server imports `@opencrane/conversations/participation`. Read tables point
to older events. The reader checks each event in the event store before using it.

## How to run or test it

Run the [chat membership tests](../../../../apps/server/test/chat-membership.test.ts)
and [child access tests](../../../../apps/server/test/child-participants.test.ts).
