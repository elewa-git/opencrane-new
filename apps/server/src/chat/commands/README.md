# Public chat requests

Keep a member's chat separate from the internal sessions that workers use.

## What it is responsible for

Check ids in the URL and request body. The [routes](../routes.ts) still
decide when to check the signed-in member and how to reply.

## Main files

[Public ids](public-ids.ts) checks the optional conversation and command
parameters, then checks the body of each submitted command.

## How it connects

[Conversations](../../../../../libs/conversations/main/src/sessions/README.md)
reserves routine session ids. [Request checks](../../../../../libs/conversations/commands/README.md)
validate the rest of a new chat, message or Stop request.

## How to run or test it

Run the [HTTP cases](../../../test/conversations/messages/chat-http.test.ts)
with the [Server test services](../../../test/README.md) available.

```sh
nice -n 10 npx vitest run apps/server/test/conversations/messages/chat-http.test.ts
```
