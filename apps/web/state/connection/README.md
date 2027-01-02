# Browser connections

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Browser connections

**Receiving live updates**

Open a chat or account page → **Receive and check new messages** → Update what the person sees

A person reading a chat expects new messages to appear without reloading the page. Their
account card also needs fresh budget figures. This part keeps a live connection open for
each of them and checks every message before the page sees it.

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

Chat and the account card each run their own connection, so closing one leaves the other
working.

The service connects to `/ws` on the page's host. HTTPS pages use a secure socket.
The [browser session](../identity/README.md) blocks new private replies while it checks
a returning tab. A notice to clear earlier output still gets through.
[Direct chat](../../src/app/features/conversations/direct/direct-chat.component.ts) subscribes from the last position it
has seen. The [account card](../../src/app/features/account/elements/budget/account-budget.component.ts) accepts a budget
only for the expected member.

### Business logic

```mermaid
flowchart TD
  decision{"Did a policy decision close the connection?"} -->|Yes| yesPath["Protected content is removed without reconnecting"]
  decision -->|No| noPath["An unexpected drop is retried after a delay"]
```

- A malformed message is discarded while the connection and the last good message are kept.
- Private replies reach only the listeners present at that moment and never enter the list
  of 20 recent messages.
- After an unexpected drop, the connection retries with varied delays of up to 30 seconds.
- If the server closes the connection for policy reasons, recent messages are cleared, the
  page is told to remove protected content and no reconnection is scheduled.
- Signing out also closes the connection.

<details>
<summary>Technical details</summary>

When someone opens a conversation, the page asks Server for new messages.
The member's account card also uses a live connection to refresh the displayed budget.
Both use the same WebSocket client. Each page can provide its own instance and close it
without interrupting another page.

</details>

## How to run or test it

Run the [wait tests](reads/read-retry.spec.ts), [connection tests](websocket.store.spec.ts) and
[private delivery tests](../conversations/personal/private-reply.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \\
  --include='../state/connection/**/*.spec.ts' \\
  --include='../state/conversations/personal/private-reply.spec.ts'
```
