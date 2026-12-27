# Chat history

A member can scroll back through earlier messages and check whether a message
was saved after losing the server's reply.

See [Conversation turns](../README.md) for the surrounding code.

## What it is responsible for

Keep the first position of each command and track which messages, replies
and Stops belong to each turn. Check that a request for the next page of chats
uses the same list and search.

## Main files

- [turn-context.ts](turn-context.ts) chooses the permitted history before a computer gets its pass.
- [initial-reply.ts](initial-reply.ts) keeps facts separate from instructions.
  It checks that both the reply and the turn fit before a pass can leave Server.
- [Initial reply types](initial-reply.types.ts) describe the selected history,
  thread and model for a turn.
- [Closure history](closure-history.ts) checks which requests started and
  whether a private process on the original computer has exited.
- [Closure types](closure-history.types.ts) identify the computer that started
  each turn and the endings already recorded.
- [private-reply.ts](private-reply.ts) checks that a reply belongs to the original private
  turn and has one saved report without the text.
- [private-reply.types.ts](private-reply.types.ts) identifies the turn, thread and computer
  that supplied a private reply.
- [chat-summary.ts](chat-summary.ts) reads the saved facts needed to start, resume or stop a turn.
- [Summary types](chat-summary.types.ts) describe the fields retained for each turn and report.
- [Visible rows](rows.ts) load history from the current join. Server checks access
  again before asking for display text and computer status.
- [History options](rows.types.ts) let Server supply the current dispatcher status.
- [public-history.ts](public-history.ts) checks creation details even when a page starts later.
- [reads.ts](reads.ts) checks active colleagues and looks up saved chat commands.
- [state.ts](state.ts) saves each member's read position and archive choice
  for the current join on the [member’s own stream](../../../../../events/conversations/main/README.robot.md#preferences)
  under their distinct [event names](../../../../../events/conversations/main/src/chat-event-type.ts).
- [list-welcome.ts](list-welcome.ts) selects the member's completed welcome for their chat list.
- [list-summary.ts](list-summary.ts) finds the first visible message and the current chat status.
- [list-cursor.ts](list-cursor.ts) signs the position for the next page and checks it on return.
  [Protocol](../../../../../protocol/conversations/list/README.md) checks the query first.

## How it connects

The [history route](../../../../../../apps/server/src/chat/live/history.ts) uses the
same display rules for a page and a live socket. A change of join while
loading invalidates the page.

[Server](../../../../../../apps/server/src/chat/credentials/turn-credentials.ts) checks the saved
session and the first start report before sending any earlier exchanges to a
computer. A replay cannot turn a shared conversation into a private one.

The [command reader](reads.ts) uses the summary to find
the original command. Event Store reads the earlier events on the first request
and can reuse the summary as new events arrive. A changed page token makes
[the route](../../../../../../apps/server/src/chat/routes.ts) return a conflict.

## How to run or test it

Run [the chat summary test](../../../../../../apps/server/test/conversations/summary/chat-summary.test.ts)
from the repository root with the local NATS test server installed.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/summary/chat-summary.test.ts
```

With the Server test services, run the [access tests](../../../../../../apps/server/test/conversations/access/permissions/chat-access-regression.test.ts)
to check removal while loading history. The
[initial delivery tests](../../../../../../apps/server/test/memory/delivery/initial/release/credentials.test.ts)
check that a reply too large to send releases no pass.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/access/permissions/chat-access-regression.test.ts
nice -n 10 npx vitest run apps/server/test/memory/delivery/initial/release/credentials.test.ts
```

[Bridge control](../../../../../../apps/server/test/computers/control/bridge/bridge-control.test.ts) checks
that closing a chat stops active work and leaves finished turns alone.

```sh
nice -n 10 npx vitest run apps/server/test/computers/control/bridge/bridge-control.test.ts
```

Check lost replies, rejoining and changes to the
welcome row with the [list tests](../../../README.robot.md#chat-lists-and-personal-choices).
