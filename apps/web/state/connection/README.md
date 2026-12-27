# Browser connections

When someone opens a conversation, the page asks Server for new messages.
The member's account card also uses a live connection to refresh the displayed budget.
Both use the same WebSocket client. Each page can provide its own instance and close it
without interrupting another page.

## What it is responsible for

Read text frames from the current socket. Ignore binary data, invalid JSON
and replies from a replaced socket. Check every message, including its chat row,
against the [shared contract](../../../../libs/protocol/connection/socket/src/messages.ts)
before notifying the page. A malformed row is discarded without closing the
socket or clearing the last good message.

Keep the latest 20 ordinary messages. Deliver private replies and notices
that clear private output only to listeners present at the time. Never put
them in the recent list.

After an unexpected disconnection, vary the retry delay up to 30 seconds.
A policy closure clears the recent list and tells the page to remove protected
content. It does not schedule a reconnect. Signing out closes the socket too.

[People](../people/README.md) and [chat](../../src/app/features/conversations/workspace/README.md) may
need to wait for a saved change to appear. Each reader decides which replies
can be retried. Cancelling a read also stops the pending wait.

## Main files

- [Read retry](reads/README.md) spaces attempts and shares one deadline across them.

- [WebSocket service](websocket.store.ts) manages the connection, retries and delivery.
- [Socket types](websocket.types.ts) describe browser frames and the connection
  states used by the workspace, direct chat and the account card.
- [Private frames](private-frame.ts) identify the two messages that the service
  and both chat screens must exclude from history.
- [Socket factory](socket-factory.ts) provides the browser socket, page address and
  source of random delays. Tests can replace all three.

## How it connects

The service connects to `/ws` on the page's host. HTTPS pages use a secure socket.
The [browser session](../identity/README.md) blocks new private replies while it checks
a returning tab. A notice to clear earlier output still gets through.
[Direct chat](../../src/app/features/conversations/direct/direct-chat.component.ts) subscribes from the last position it
has seen. The [account card](../../src/app/features/account/elements/budget/account-budget.component.ts) accepts a budget
only for the expected member.

## How to run or test it

Run the [wait tests](reads/read-retry.spec.ts), [connection tests](websocket.store.spec.ts) and
[private delivery tests](../conversations/personal/private-reply.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \\
  --include='../state/connection/**/*.spec.ts' \\
  --include='../state/conversations/personal/private-reply.spec.ts'
```
