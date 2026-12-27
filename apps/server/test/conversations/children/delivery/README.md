# Starting and sharing a side conversation

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Side conversation tests](../README.md) › Starting and sharing a side conversation

**Getting help in a side conversation**

Ask an assistant for help → **Check who may start work** → Share the reviewed answer

A person can take a question to an assistant in a side conversation, then share the reviewed
answer with the original chat. These tests check that an unapproved start is refused before
any spending limit is requested, and that sharing respects access to both chats. A failure
could mean unapproved work begins or a private answer reaches the wrong readers.

## What it is responsible for

Refuse an unapproved start before asking for a spending limit. Check the
reviewed answer and access to both chats before saving a publication in
the original conversation.

## Main files

- [Admission](child-turn-admission.test.ts) checks the execution mode
  and who can start the first turn.
- [Starting](child-start.test.ts) checks that retrying the first message
  starts the assistant's Computer once.
- [Review changes](publication-cases.ts) name the altered fields, access
  changes and points at which a concurrent request can arrive.
- [Publication](child-publication.test.ts) checks which messages may be
  shared and what happens when a chat closes during the request.

## How it connects

The tests send requests through Server's chat handlers and read the saved events to confirm
what was actually shared.

[Server chat handlers](../../../../src/chat/README.md) check the request
against the [side conversation rules](../../../../../../libs/conversations/main/src/turns/children/README.md).
The tests read the events in NATS to check what was actually shared.
The [review checks](../../../../../../libs/conversations/main/src/turns/children/publication.validators.ts)
read the signed review fields before a test changes the turn or conversation.
The [chat row checks](../../../../../../libs/protocol/chat/feed/src/feed.ts) keep extra
fields in each message so a replay must match the whole original row.

## How to run or test it

With the [Server test services](../../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/delivery/`.
