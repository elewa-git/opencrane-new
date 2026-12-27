# Side conversation requests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Side conversation tests](../README.md) › Side conversation requests

**Getting help in a side conversation**

Choose a message to share → **Check author and audience** → Open the side conversation

Asking an assistant about a chat message also shares that message with the people invited to
the side conversation. These tests check that the person asking wrote the message and may
share it with everyone chosen. A failure could mean someone shares another person's words, a
retry changes who pays, or a reader sees a link to a chat they cannot open.

## What it is responsible for

Keep the same source, audience and payer when a caller retries. Check the
source link against the conversations each reader can still see.

## Main files

- [Request cases](request-cases.ts) and the [shared wire examples](../wire-examples.ts)
  describe the audience changes and the replies readers should receive.
- [Request checks](child-requests.test.ts) cover the author, participants
  and paying group.
- [Starting the chat](child-summon.test.ts) repeats a reviewed request
  after a restart or a lost reply.
- [Participant access](child-participants.test.ts) checks the history available
  to a newly invited person.
- [Source links](child-origin.test.ts) check access to both conversations.

## How it connects

The tests compare each reply from Server with the original saved request and the
conversation list.

[Server chat handlers](../../../../src/chat/README.md) use the
[side conversation rules](../../../../../../libs/conversations/main/src/turns/children/README.md).
The tests compare the HTTP response with the original request saved in NATS
and the conversation list read from PostgreSQL.
[Saved side chat checks](../../../../../../libs/events/conversations/membership/src/children.ts)
identify the exact source message. The [socket message check](../../../../../../libs/protocol/json/src/message-json.ts)
keeps every field so an unexpected token would fail the test.

## How to run or test it

With the [Server test services](../../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/requests/`.
