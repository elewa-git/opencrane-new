# Checks for a side conversation

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Side conversation requests](../README.md) › Checks for a side conversation

**Asking an assistant about a group message**

Review the choices → **Submit a checked request** → Follow its status

Starting a side conversation takes several stages, from the first review to a possible
retry. This guide covers what a member must supply at each stage and what the browser may
learn in return. Clear statuses separate a queued start from one that failed or remains
unconfirmed.

## What it is responsible for

Check the input and reply fields for each operation and limit which
identifiers Web can receive when it asks for a status.

## Main files

[Chat origin](origin.ts) exports `chatOriginSchema` via
`@opencrane/protocol-conversations-children/origin` and reveals the original
message only if the requester can see the parent.

[Child requests](child-requests.ts) requires explicit reviewed choices
and recognises stale reviews and queued, failed or unconfirmed starts.

## How it connects

Server uses the checked fields and verifies the signed review before acting on its contents.

Use the [initial audience limit](../../../../events/conversations/membership/src/groups.ts),
the [conversation IDs](../../../../events/conversations/main/src/ids.ts)
and the [saved request checks](../../../../events/conversations/children/src/child-request.ts).
[Server](../../../../../apps/server/src/chat/children/child-routes.ts)
verifies a signed review before acting on its contents.

### Business logic

```mermaid
flowchart TD
  decision{"Is the review still current?"} -->|Yes| yesPath["Continue with the remaining checks"]
  decision -->|No| noPath["Report a stale review"]
```

- A start needs explicit reviewed choices.
- Stale reviews are recognised.
- Status replies limit which identifiers Web can receive.

<details>
<summary>Technical details</summary>

The [message contract](../README.md) describes each stage from a first
review to a request to retry a saved failure.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations-children`
from the repository root. See the [test guide](../test/README.md).
