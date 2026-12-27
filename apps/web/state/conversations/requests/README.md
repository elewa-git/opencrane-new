# Assistant chat requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Assistant chat requests

**Chatting with an assistant**

Write a message → **Send it and check the answer** → Show the result in the chat

An assistant chat depends on answers from Server about who is signed in, what was said and
whether a message was saved. This part checks those answers before the conversation uses
them.

## What it is responsible for

Read identity, conversation history and saved command status. Keep the original
message id and selected options with a retry and distinguish refusal from a lost reply.

## Main files

- [HTTP requests](chat-session-http.ts) check each response against the expected contract.
- [Request types](chat-session-http.types.ts) describe the command and distinguish an
  incomplete welcome from a refused personal plan.
- [History page](history-page.types.ts) describes the reply shared with Direct chat.
- [Pending message](pending-message.types.ts) keeps the draft and its attachments together.

## How it connects

Stores make these requests on behalf of the screen and use the checked replies to update the
chat.

The [session](../session/chat-session.store.ts) supplies the selected conversation. The
[Protocol contract](../../../../../libs/protocol/chat/feed/src/feed.ts) checks the replies.
Components ask their store to act and never send these requests directly.

### Business logic

- A retry keeps the original message id and selected options.
- A refusal is reported separately from a lost reply.
- An incomplete welcome is also distinguished from a refused personal plan.

## How to run or test it

Run the [request checks](chat-session-http.spec.ts) and
`nice -n 10 npm run lint:web-requests` from the repository root.
