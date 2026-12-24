# Chat request examples

Try valid and invalid requests without starting a chat service.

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
