# Conversation events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Conversation events

**Holding a conversation with an assistant**

Send a message → **Check each report** → Show the saved chat

While answering a question, an assistant may send text, show progress on a tool and then
report that it has finished. Everything that writes or reads the chat must agree on what
each report is called and what it contains. These checks provide those shared names and
fields.

## What it is responsible for

Check the words in a conversation and name the reports from an agent’s Computer.
[Conversations](../../conversations/README.md) checks the report and
[Server](../../../apps/server/src/chat/reports/reports.ts) checks the turn before saving it.

## Main files

[Conversation checks](main/README.md) cover IDs, event names, subjects and preference authors.
[Membership](membership/README.md) checks creation, participation and closure for each
kind of chat. Archive and read choices refer to the join that gave a member access.
[Child work](children/README.md) follows requests, failed attempts, retries and published results.
[Conversation text](prose/README.md) checks the characters and length of saved text.
[Computer reports](reports/README.md) names the accepted updates, labels and failure reasons.
[Activity](activity/README.md) checks commands and native refusals. It describes how to
record missing text or a private process exiting.
[Assistant turns](turns/README.md) checks the fields in each turn, message and stop request.

## How it connects

The [registry](../main/src/registry.ts) associates a name with the fields
the event store will accept. [Protocol](../../protocol/chat/feed/src/feed.ts)
uses the same names to check rows sent to a browser.

## How to run or test it

Run the [report tests](reports/README.md#how-to-run-or-test-it) from the repository root.
