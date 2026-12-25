# Codex replies

Check the request and response boundary between a Computer and its Codex process.

## What it is responsible for

Read replies from a pair of local pipes. Preserve the caller's request id and keep a missing
acknowledgement result distinct from malformed fields.

## Main files

[Request and reply checks](request-reply.test.ts) cover a resumed thread, an unsubscribe
acknowledgement and a damaged thread response.

## How it connects

The [connection](../../../src/codex/codex-connection.ts) pairs each reply with a request.
[Reply checks](../../../src/codex/notifications/request-reply.ts) check the returned value
before a thread operation uses it.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/connection/request-reply.test.ts
```
