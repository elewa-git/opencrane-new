# Archiving a direct chat

A member can put a conversation away without removing it for anyone else.
The choice applies only to that member’s current time in the conversation.

## What it is responsible for

Remember the original command after an interrupted request. Offer the
same change again only after the server confirms it is missing.

## Main files

The [archive store](archive.store.ts) keeps the reviewed row, the pending
choice and the message a member sees after checking it.

## How it connects

The [page](../page.store.ts) reloads the selected chat. The
[request helpers](../requests/README.md) save and check the choice
against the member’s current join.

## How to run or test it

Run the [archive tests](archive.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
