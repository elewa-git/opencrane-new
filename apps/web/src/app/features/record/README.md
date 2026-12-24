# Record

A member can review what was decided and what happened afterwards. For
example, a spending decision and confirmation that a service charged for a
turn can arrive at different times.

## What it is responsible for

- Keep the decision and the observed result separate.
- Offer permitted evidence and hide private records when access ends.
- Let a member check a result without repeating a command.

## Main files

[History](history/README.md) contains the organisation change list, its
evidence dialog and the action history for a conversation. The
[tests](history/audit.component.spec.ts) exercise filters, older results,
refusals, incomplete replies and the links that may be shown.

## How it connects

[Page selection](../../navigation/app-page.component.ts) opens history. The
[server](../../../../../server/README.md) checks access for each request.
The [history store](../../../../state/record/README.md) checks each reply with
[Protocol](../../../../../../libs/protocol/main/README.md) and displays
only the evidence supplied for that request.

## How to run or test it

From the repository root, use the intercepted history replies with

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/record/history/*.spec.ts'
```
