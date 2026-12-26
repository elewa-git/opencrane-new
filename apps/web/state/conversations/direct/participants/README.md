# Direct chat participants

A person can search for colleagues and see who belongs to a group chat.
Changing a company group leaves an existing chat’s participants unchanged.

## What it is responsible for

Keep known names across search pages. Offer only eligible people for a
new invitation. Use the membership the member reviewed for a change.

## Main files

The [colleague search](colleagues.store.ts) and [lookup](colleague-lookup.ts)
connect a member id to a name. The [participant store](participants.store.ts)
checks whether a member can make a change or leave.

## How it connects

The [page](../page.store.ts) owns the selection.
[Chat requests](../requests/README.md) check the server’s answers.
The [participant panel](../../../../src/app/features/conversations/direct/README.md)
displays only the current conversation.

## How to run or test it

Run the [participant tests](../../../../src/app/features/conversations/direct/checks/direct-chat-participants.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
