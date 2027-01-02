# Colleague chat test helpers

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website and browser tests](../../../README.md) › [Website test helpers](../../README.md) › [Conversation test messages and receipts](../README.md) › Colleague chat test helpers

**Checking conversations**

Choose a colleague → **Send a test message** → Control the reply

Two colleagues can talk without an assistant taking part. These helpers open that kind of
chat with its own colleagues, saved messages and simulated socket replies. A failure can
mean that the wrong message was sent or that a delayed, refused or interrupted reply was
handled badly.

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

The colleague chat tests mount the real component and use these helpers to select people,
enter messages and decide how each request is answered.

The [colleague chat tests](../../../../src/app/features/conversations/direct/README.md)
mount the real component. Requests use the same [message fields](../workspace-message.ts)
as the assistant workspace.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/direct/**/*.spec.ts'
```
