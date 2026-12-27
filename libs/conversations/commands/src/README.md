# Reading a chat request

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Chat commands](../README.md) › Reading a chat request

**Taking part in a chat**

Server identifies member and chat → **Read the submitted request** → Check membership and save

A chat request may arrive with missing or contradictory fields. The request checks return a
command only when the fields are valid together, and they keep any personal plan choice
separate from the message.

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

Server uses the checked command to continue the request, while the write checks help it
recognise a retry or a new event.

[Server](../../../../apps/server/src/chat/routes.ts) supplies the member and chat
ids. The checks use [chat events](../../../events/conversations/README.md)
for group and message limits and [Protocol](../../../protocol/models/chatgpt/src/plan.ts)
for the plan offer.

### Business logic

- Membership, payment and retry handling remain the caller's responsibility.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/conversations-commands` from the
root. See the [package guide](../README.md) for command examples.
