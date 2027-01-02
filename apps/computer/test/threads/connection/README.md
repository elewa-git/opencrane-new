# Codex replies

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Conversation threads](../README.md) › Codex replies

**Continuing a conversation with an assistant**

Send Codex a thread request → **Match and check its reply** → Use the result in the thread

The Computer asks Codex to resume or leave a thread, then waits for the matching reply.
These checks send replies through local pipes, including a damaged one and an
acknowledgement with no result. A failure could mean that a reply is matched to the wrong
request or that faulty details reach the conversation.

## What it is responsible for

Read replies from a pair of local pipes. Preserve the caller's request id and keep a missing
acknowledgement result distinct from malformed fields.

## Main files

[Request and reply checks](request-reply.test.ts) cover a resumed thread, an unsubscribe
acknowledgement and a damaged thread response.

## How it connects

The connection pairs each reply with its request, and the reply checks examine the returned
value before a thread operation uses it.

The [connection](../../../src/codex/codex-connection.ts) pairs each reply with a request.
[Reply checks](../../../src/codex/notifications/request-reply.ts) check the returned value
before a thread operation uses it.

### Business logic

- A missing acknowledgement result is kept distinct from malformed fields.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/connection/request-reply.test.ts
```
