# Conversation test messages and receipts

Check that a conversation sends the intended message, file or read position.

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

The [conversation stores](../../../state/conversations/README.md) use these
responses when testing saved changes and lost replies. The helpers use Protocol to
validate a reply before returning it to the store.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/conversations/**/*.spec.ts'
```
