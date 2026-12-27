# Initial Memory for a private turn

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Initial Memory for a private turn](../README.md) › Source

**Supplying facts to a private turn**

Receive a running private turn → **Select and recheck permitted facts** → Hand the text over once

A member's saved preferences and pinned facts can help an assistant respond to a private
request. The code here picks a small set that the turn may use and checks access before
handing over any text. The turn is already running, so no computer is started and no tool is
called.

## What it is responsible for

Check the requester, the current computer and the scope before including
a fact. Check again before returning the preview.

## Main files

- [access.ts](access.ts) confirms membership and remembers the permissions
  checked for this load.
- [delivery-policy.ts](delivery-policy.ts) identifies the grants to check at each handover.
- [delivery.ts](delivery.ts) records the selected revisions. It checks
  the keys, turn and access again before handing over the text once.
- [record-delivery.procedure-step.ts](record-delivery.procedure-step.ts) saves a preparation or a load after those checks.
- [release-checks.procedure-step.ts](release-checks.procedure-step.ts) repeats the checks just before the text is handed over.
- [initial.types.ts](initial.types.ts) ties permission checks and saved revisions to one turn.
- [preview.ts](preview.ts) selects permitted preferences and pinned facts.
  It checks the size of the block the computer would receive.
- [preview-candidates.procedure-step.ts](preview-candidates.procedure-step.ts) reads the facts a turn may receive and opens
  their text.
- [preview.schema.ts](preview.schema.ts) checks the request and the saved records behind it.
- [models](models/README.md) describes a fact considered for a preview.

## How it connects

Server supplies the running turn, and the checked text goes to the computer handling it.

[Server](../../../../apps/server/src/memory/README.md) supplies the turn.
[People](../../../people/main/README.md) checks saved membership.
[Permission](../../../authz/main/README.md) checks current rights.
[Isolation](../../../isolation/README.md) checks the private keys.
[Models](../../../models/decisions/memory/src/memory-context.ts) checks the turn and
the saved Recall policy for each scope. Preview and delivery make these checks
locally. They do not start a computer or call a tool.

### Business logic

```mermaid
flowchart TD
  decision{"Do access and keys still pass?"} -->|Yes| yesPath["Hand over the text once"]
  decision -->|No| noPath["Withhold the text"]
```

- The requester, current computer and collection must pass checks before a fact is included,
  and access is checked again before the preview returns.
- Delivery records the chosen revisions, rechecks the keys, turn and access, then hands over
  the text once.

<details>
<summary>Technical details</summary>

[Initial delivery](../README.md) prepares a small set of facts for a turn
that is already running.

</details>

## How to run or test it

Run the [initial delivery tests](../../../../apps/server/test/memory/delivery/initial/README.md)
with the [Server test services](../../../../apps/server/README.md#how-to-run-or-test-it).
