# Conversation test messages and receipts

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website and browser tests](../../README.md) › [Website test helpers](../README.md) › Conversation test messages and receipts

**Checking conversations**

Capture a browser request → **Validate its message or file** → Return a receipt or refusal

A conversation test needs to know that the right message, file or read position was sent.
These helpers check the request before supplying a simulated receipt or refusal. A failure
can mean that the browser sent the wrong details or handled the reply incorrectly.

## What it is responsible for

Validate requests from the browser before supplying a receipt or refusal. Both
colleague chats and assistant sessions send messages with these fields.

## Main files

- [Chat endpoints](chat-endpoints.ts) identify browser requests independently of the app.
- [Conversation changes](conversation-change.ts) checks read and archive commands.
- [Messages and files](workspace-message.ts) checks outgoing text and attachments
  and prepares saved message and upload receipts. Its [input fixture](workspace-message.types.ts)
  needs only the host element and a way to render the change.
- [Colleague chats](direct/README.md) simulate people choosing and messaging a colleague.
- [Assistant sessions](workspace/README.md) exercise chat controls and socket updates.

## How it connects

The conversation store tests use these responses to check saved changes and lost replies in
colleague chats and assistant sessions.

The [conversation stores](../../../state/conversations/README.md) use these
responses when testing saved changes and lost replies. The helpers use Protocol to
validate a reply before returning it to the store.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/conversations/**/*.spec.ts'
```
