# Reading a chat request

Read a command from the submitted fields and the chat id in the URL.

## What it is responsible for

Check which fields belong together. Leave membership, payment and retry
checks to the caller.

## Main files

[Request checks](request.ts) reject extra fields and separate the plan choice
from the message. [Request types](request.types.ts) distinguish the submitted
choices from a checked command. [Write checks](write-check.ts) identify a
retry or a new event. [Their types](write-check.types.ts) tell Server when
to return a deadline.

## How it connects

[Server](../../../../apps/server/src/chat/routes.ts) supplies the member and chat
ids. The checks use [chat events](../../../events/conversations/README.md)
for group and message limits and [Protocol](../../../protocol/main/src/chat.ts)
for the plan offer.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/conversations-commands` from the
root. See the [package guide](../README.md) for command examples.
