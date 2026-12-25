# Shared assistant tests

Check how people in a group use one assistant without gaining access
to someone else's conversation.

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

[Server chat handlers](../../../src/chat/README.md) check membership and
group grants before a turn. The [side conversation tests](../children/README.md)
cover choosing a source message and sharing a reviewed answer.

## How to run or test it

With the [Server test services](../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/shared/`.
