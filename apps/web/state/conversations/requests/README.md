# Assistant chat requests

Check replies before an assistant conversation can use them.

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

The [session](../session/chat-session.store.ts) supplies the selected conversation. The
[Protocol contract](../../../../../libs/protocol/main/src/chat.ts) checks the replies.
Components ask their store to act and never send these requests directly.

## How to run or test it

Run the [request checks](chat-session-http.spec.ts) and
`nice -n 10 npm run lint:web-requests` from the repository root.
