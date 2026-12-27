# Tool permission choices

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Tool permission choices

**Setting tool permissions**

Open the reviewed policy → **Choose and stage rules** → Confirm the saved change

An administrator may change several tool rules before saving them. Keeping those choices
with the policy version they reviewed shows which version the changes apply to. The summary
counts both saved and edited choices.

## What it is responsible for

Stage choices while editing and check the saved command after a lost reply. Refuse
incompatible choices for a tool without the required declaration.

## Main files

The [policy store](tool-policy.store.ts) holds the current [edit and save
state](tool-policy.types.ts). The [choices](tool-policy-choices.ts) identify which modes can
be selected and count the saved and edited choices shown in the summary.

The [policy requests](tool-policy-http.ts) give the editor and integration details the same
address for the selected tool server and check the saved reply before confirming a change.

## How it connects

The policy editor displays these choices, while the access stores independently check who
can use a published tool.

The [policy editor](../../../src/app/features/tools/policy/README.md) displays these
choices. The [access stores](../access/README.md) independently check who can use a
published tool.

### Business logic

```mermaid
flowchart TD
  decision{"Does the tool support this choice?"} -->|Yes| yesPath["Stage the choice"]
  decision -->|No| noPath["Refuse the choice"]
```

- Choices remain staged while the administrator is editing.
- Incompatible choices are refused when a tool lacks the required declaration.
- After a lost reply, the saved command is checked before the change is confirmed.

## How to run or test it

Run the [policy store tests](tool-policy.store.spec.ts) for outdated revisions, a missing
reply and loss of access.
