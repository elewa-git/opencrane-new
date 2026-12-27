# Asking an assistant from a group chat

A participant can ask an assistant about a saved message. The review
shows which people can receive the reply and which group pays.

## What it is responsible for

Limit the audience to people who could read the source message.
Keep the original request id if the reply is interrupted.

## Main files

The [review store](child-review.store.ts) checks the assistant and
audience. [Review types](child-review.types.ts) identify the message
and any request that still needs checking.

## How it connects

The [page](../page.store.ts) supplies the selected conversation.
[Protocol](../../../../../../libs/protocol/conversations/children/README.md) checks
the reviewed audience, payer and allowance.
[Chat requests](../requests/README.md) check what the server accepted.
The [review dialog](../../../../src/app/features/conversations/direct/README.md)
asks the member to confirm the audience.

## How to run or test it

Run the [review tests](child-review.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
