# Colleague chat test helpers

Open a conversation between two people without starting an assistant.

## What it is responsible for

Give each test a separate list of colleagues, saved messages and socket replies.
Check the browser requests before deciding how to respond.

## Main files

- [Direct chat fixture](direct-chat-fixture.ts) opens a chat and clears the test
  session when the scenario ends.
- [Controls](direct-chat-controls.ts) selects colleagues and enters messages.
- [Requests](direct-chat-http.ts) and [reply types](direct-chat-http.types.ts) let
  tests delay, refuse or interrupt one response.
- [Command checks](direct-chat-command.validator.ts) read messages and subscriptions.

## How it connects

The [colleague chat tests](../../../../src/app/features/conversations/direct/README.md)
mount the real component. Requests use the same [message fields](../workspace-message.ts)
as the assistant workspace.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/direct/**/*.spec.ts'
```
