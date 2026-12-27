# Public chat requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Public chat requests

**Managing your own conversations**

Choose a chat action → **Check the request** → Finish or close the chat

Members start chats, share replies from side conversations and close chats they have
finished with. This part checks those requests and keeps them away from the internal
sessions used by background workers.

## What it is responsible for

Check ids in the URL and request body. Show the proposed audience before
publishing a reply from a side conversation. After closure, find each
unfinished turn and ask its original computer to stop.

## Main files

[Public ids](public-ids.ts) checks each conversation and command id.
[Personal chat setup](personal-chat-setup.ts) checks whether the member has
an assistant and access to a model before offering payment choices.
When the check fails, return the member's chat context with personal chat
unavailable. The service logger removes sensitive details from the warning.
[Publication routes](publications.ts) handle the review and final request.
[Close cleanup](close-cleanup.ts) checks the saved outcome before recording
a missing result or sending Stop. [Recovery inputs](close-cleanup.types.ts)
keep each result tied to the original chat and Computer.

## How it connects

The chat handlers use these checks for signed-in members before acting on a request.

[Chat routes](../routes.ts) check the signed-in member.
[Conversations](../../../../../libs/conversations/main/src/sessions/README.md)
reserves routine session ids. [Request checks](../../../../../libs/conversations/commands/README.md)
validate the rest of a new conversation, message or Stop request.
[Personal chat](../../../../../libs/conversations/main/src/sessions/personal-chat.ts)
supplies the model and available payment options.
[Closure history](../../../../../libs/conversations/main/src/turns/history/closure-history.ts)
identifies the turns the server can safely finish.

### Business logic

```mermaid
flowchart TD
  decision{"Is personal chat available?"} -->|Yes| yesPath["Offer payment choices"]
  decision -->|No| noPath["Show it as unavailable"]
```

- Payment choices appear only when the member has an assistant and access to a model. A
  failed check shows personal chat as unavailable.
- The proposed audience is shown before a side conversation reply is shared.
- After closure, each unfinished turn is found and its original computer is asked to stop.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/messages
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/plans/personal-chat-{setup,failure}.test.ts
```
