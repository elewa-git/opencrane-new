# Model access during a turn

Keep the model and its permission with the turn that Server admitted.

## What it is responsible for

A grant lets the Computer use one model until a deadline. A renewal must refer
to the same turn and model. If a turn ends while permission is being installed,
remove that permission before the next turn can reuse its thread.

## Main files

[Turn access](turn-access.ts) checks the admitted input, shares pending renewals
on a thread and revokes grants that arrive after a stop.
[Access controls](access.types.ts) describe which parts of the running session
can check ownership and withdraw a grant.
[Failure messages](messages.ts) keep private details out of access errors.

## How it connects

The [runner](../turn-runner.ts) coordinates the turn.
[Grant requests](../active/grant-requests.ts) match Server replies to start reports.
The [driver](../driver/README.md) installs access on the local gateway proxy.

## How to run or test it

From the repository root, check admissions, renewal and interruption together.

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-model.test.ts
```
