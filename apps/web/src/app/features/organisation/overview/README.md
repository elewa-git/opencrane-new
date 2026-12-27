# Organisation overview

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Organisation navigation](../README.md) › Organisation overview

**Running an organisation**

Open organisation settings → **See which tasks need attention** → Open the provider, call or invitation

Problems are easier to deal with when they are listed together. Owners and administrators
can start here to check a provider, inspect a spending problem or follow an invitation.

## What it is responsible for

- Keep tasks in the order received, even when another page is added.
- Show recent checks separately and name sources that could not be read.
- Keep older results when a refresh fails and clear private details on refusal.
- Offer setup only after all provider results have arrived.

## Main files

[The overview](overview.component.ts) supplies the [task list](overview.component.html)
and its [styles](overview.component.css). The [tests](overview.component.spec.ts)
check missing replies, links, keyboard focus and pagination.

## How it connects

The overview store reads tasks from the server, and the page tells the organisation frame
which links are permitted.

The [overview store](../../../../../state/organisation/overview.store.ts) reads
tasks for this visit. The [server](../../../../../../server/src/overview/README.md) supplies the
current tasks and source times. Overview reports the permitted pages to the
[organisation frame](../shell/README.md). It opens only recognised browser
addresses for actions such as checking a change in
[history](../../record/history/README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Was access refused?"} -->|Yes| yesPath["Clear private details"]
  decision -->|No| noPath["Show the latest or older results"]
```

- Sources that could not be read are named, and recent checks appear separately.
- A failed refresh keeps older results, while a refusal clears private details.
- Provider setup is offered only after all provider results have arrived.

## How to run or test it

Run from the repository root. The tests intercept the overview request.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/organisation/overview/*.spec.ts'
```
