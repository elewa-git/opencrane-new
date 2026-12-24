# Sending a human message

Choosing recipients keeps the message as a draft. Sending the first
message creates the conversation and waits for access to take effect.

## What it is responsible for

Preserve the reviewed audience and original message after a lost reply.
Check the existing request before offering a retry. Keep later edits
when the member changes the draft during a send.

## Main files

[Drafts](draft.store.ts) keep text with the intended recipients.
The [sender](sending.store.ts) checks the reply against the
[original request](sending.types.ts).

## How it connects

The [page](../page.store.ts) selects the conversation after creation.
[Request helpers](../requests/README.md) post the message and check
the original command if a reply is interrupted.

## How to run or test it

Run the [draft tests](draft.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
