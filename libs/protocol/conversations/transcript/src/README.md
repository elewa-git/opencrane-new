# Conversation change names

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Transcript and receipt names](../README.md) › Conversation change names

**Following a conversation**

Receive a checked row → **Look up the change name** → Assemble the visible message

A conversation contains more than messages. It also records file changes, turn outcomes and
tool reports. These shared names let the browser recognise each kind of saved row that it
can display.

## What it is responsible for

Name the receipts, message and file changes, turn outcomes and tool reports.

## Main files

[Conversation events](conversation-event.ts) define `ConversationEvent`.

## How it connects

Web uses the names to check receipts and assemble visible messages. It can do this without
loading the full event registry or the Angular page framework.

[Web state](../../../../../apps/web/state/conversations/README.md) checks receipts
and assembles visible messages. Import the [event names](../README.robot.md#event-owners)
without the registry or Angular.

### Business logic

- Receipts, message changes, file changes, turn outcomes and tool reports are named
  separately.
- Recognising a name gives the reader no additional access.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
