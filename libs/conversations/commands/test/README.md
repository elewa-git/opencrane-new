# Chat request examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Chat commands](../README.md) › Chat request examples

**Taking part in a chat**

Build an example request → **Run the request checks** → Compare the validation result

These examples try good and bad chat requests without starting a chat service. They cover
posts with no attachments, one file or a full list, along with a plan offer without consent
and a repeated chat id. A failure could mean that a valid post is refused, or that a plan
choice is accepted without the member's agreement.

## What it is responsible for

Pin the permitted file counts and show when a personal plan can be chosen.
The [Server suite](../../../../apps/server/test/conversations/messages/README.md)
checks that a member can save and read a message.

## Main files

[Request tests](request.test.ts) submit a post with no attachments, one or a full
list. They also try a plan offer without consent and a repeated chat id.

## How it connects

The tests call [the request checks](../src/request.ts) with example fields.
They use Vitest assertions and compare validation errors from Zod.

## How to run or test it

Run `nice -n 10 npx vitest run libs/conversations/commands/test/` from the root.
