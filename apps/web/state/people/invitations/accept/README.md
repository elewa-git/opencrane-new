# Accepting an invitation

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [People state and requests](../../README.md) › [Issuing invitations](../README.md) › Accepting an invitation

**Joining an organisation**

Open the invitation link → **Confirm account and name** → Enter the workspace

An invitation names a particular account, so the recipient needs to confirm they are signed
in with it. This part checks the link and session before accepting a display name.

## What it is responsible for

Check the link and session before accepting a display name. Keep a lost reply separate
from an explicit refusal. Open the workspace only after a confirmed result.

## Main files

[InvitationJoinStore](invitation-join.store.ts) manages one acceptance. [Invitation
details](invitation-join.types.ts) relate the link, draft name and command ID.

## How it connects

The join page supplies the link and opens the workspace once acceptance is confirmed.

The [join page](../../../../src/app/features/people/invitations/README.md) supplies the
link. An administrator [issues it](../README.md) in a separate visit.

### Business logic

```mermaid
flowchart TD
  decision{"Acceptance confirmed?"} -->|Yes| yesPath["Open the workspace"]
  decision -->|No| noPath["Keep it closed"]
```

- A lost reply is kept separate from a refusal.
- The workspace stays closed until there is a confirmed result.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Acceptance
tests](invitation-join.store.spec.ts) check cancellation, separate visits and overlong
names.
