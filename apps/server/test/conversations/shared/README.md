# Shared assistant tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Shared assistant tests

**Sharing an assistant with a group**

Grant the group access → **Check each person's request** → Work in a separate session

A group can share one assistant while each person's private session stays separate. These
tests follow access from the first grant to a conversation on the assistant's Computer,
including people joining and being removed. A failure could mean someone resumes a
colleague's private session or uses the assistant without permission.

## What it is responsible for

Follow group access from the first grant to a conversation on the
assistant's Computer. Verify that a different requester cannot resume
the previous person's private session.

## Main files

- [Test services and bridge](assistant/README.md) keep the same saved history across requests.
- [Shared assistant access](shared-assistant.test.ts) covers creation, grants
  and what each person can request.
- [Side conversation access](shared-child.test.ts) checks joins, removals and
  the result of replaying them.
- [The report check](shared-child-reports.test.ts) checks which output
  belongs to an admitted start.
- [Session isolation](../../../../computer/test/bridge/sessions/shared-runtime.test.ts) checks that a change
  of requester keeps the two sessions separate.

## How it connects

The tests send requests through Server's chat handlers, which check membership and group
grants before each turn.

[Server chat handlers](../../../src/chat/README.md) check membership and
group grants before a turn. The [side conversation tests](../children/README.md)
cover choosing a source message and sharing a reviewed answer.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/shared/`.
