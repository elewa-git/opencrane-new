# Direct chat participants

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Direct chat participants

**Managing a group chat**

Open the group chat → **Search for a colleague** → Review the updated membership

People in a group chat need to know who else is there before they invite someone or leave.
This part finds colleagues by name, shows the current participants and checks whether a
member may make a change.

## What it is responsible for

Keep known names across search pages. Offer only eligible people for a
new invitation. Use the membership the member reviewed for a change.

## Main files

The [colleague search](colleagues.store.ts) and [lookup](colleague-lookup.ts)
connect a member id to a name. The [participant store](participants.store.ts)
checks whether a member can make a change or leave.

## How it connects

The participant panel displays the result for the conversation that is open.

The [page](../page.store.ts) owns the selection.
[Chat requests](../requests/README.md) check the server’s answers.
The [participant panel](../../../../src/app/features/conversations/direct/README.md)
displays only the current conversation.

### Business logic

- Only eligible people are offered for a new invitation.
- Each change relies on the membership the member reviewed.
- Changing a company group leaves the participants of an existing chat as they were.

## How to run or test it

Run the [participant tests](../../../../src/app/features/conversations/direct/checks/direct-chat-participants.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
