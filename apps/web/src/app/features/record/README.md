# Record

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Record

**Reviewing past decisions**

Open the organisation or conversation history → **Compare a decision with its result** → Open the permitted evidence

A decision and its result can arrive at different times. For example, someone may approve
spending before a service confirms the charge. This area keeps both facts separate so a
member can see what was decided and what happened afterwards.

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

Members open history from the website, and the server checks their access for every request.

[Page selection](../../navigation/app-page.component.ts) opens history. The
[server](../../../../../server/README.md) checks access for each request.
The [history store](../../../../state/record/README.md) checks each reply with
[Protocol](../../../../../../libs/protocol/record/history/README.md) and displays
only the evidence supplied for that request.

### Business logic

- Private records are hidden when access ends.
- Checking a result never repeats the original command.

## How to run or test it

From the repository root, use the intercepted history replies with

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/record/history/*.spec.ts'
```
