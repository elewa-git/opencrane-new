# Model access during a turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Model access during a turn

**Getting a reply from an assistant**

Server admits a turn → **The turn receives timed model access** → Access is renewed or withdrawn

An assistant needs permission to use a model, and that permission lasts only until a
deadline. This code ties it to one turn and one model. If a long reply needs more time, the
renewal must refer to the same pair.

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

The runner coordinates the turn, and the driver installs its access on the local gateway
proxy.

The [runner](../turn-runner.ts) coordinates the turn.
[Grant requests](../active/grant-requests.ts) match Server replies to start reports.
The [driver](../driver/README.md) installs access on the local gateway proxy.

### Business logic

```mermaid
flowchart TD
  decision{"Does the renewal match the turn and model?"} -->|Yes| yesPath["Continue with the renewal"]
  decision -->|No| noPath["Refuse the renewal"]
```

- Pending renewals on a thread are shared.
- A grant that arrives after a stop is revoked.
- If a turn ends while access is being installed, that access is removed before the next
  turn can reuse the thread.
- Access errors keep private details out of their messages.

## How to run or test it

From the repository root, check admissions, renewal and interruption together.

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-model.test.ts
```
