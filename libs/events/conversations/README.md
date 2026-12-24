# Conversation events

An assistant can send text, tool progress and the outcome of a turn to the
same conversation. Each report needs a name that writers and readers agree on.

## What it is responsible for

Share the names used to record activity from an agent's Computer.
[Conversations](../../conversations/README.md) checks the report and
[Server](../../../apps/server/src/chat/reports.ts) checks the turn before saving it.

## Main files

[Computer reports](reports/README.md) defines the names of the accepted reports.

## How it connects

The [registry](../main/src/registry.ts) associates a name with the fields
the event store will accept. [Protocol](../../protocol/main/src/chat.ts)
uses the same names to check rows sent to a browser.

## How to run or test it

Run the [report tests](reports/README.md#how-to-run-or-test-it) from the repository root.
