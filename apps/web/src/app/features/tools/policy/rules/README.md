# Reviewing tool rules

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Tools and access](../README.md) › Reviewing tool rules

**Making a tool server available to colleagues**

Load the current tool list → **Choose a rule for each tool** → Confirm the change was saved

An administrator needs to decide how each tool on a server may be used. This editor shows
the available choices for every tool and explains why an option may be blocked.

## What it is responsible for

Offer edits against the current catalogue. Let the administrator check an uncertain save
before trying again or returning to the integration.

## Main files

The [editor](tool-policy.component.ts) displays [mode choices](tool-policy.component.html)
and restores focus after checking a change.

## How it connects

The policy store holds the draft and verifies saved replies, while a separate editor handles
who has access.

The [policy store](../../../../../../state/tools/policy/README.md) holds the draft and
verifies saved replies. The [audience editor](../tool-audience.component.ts) handles access
separately.

### Business logic

```mermaid
flowchart TD
  decision{"Is the save confirmed?"} -->|Yes| yesPath["The saved rule is shown"]
  decision -->|No| noPath["The administrator checks its status"]
```

- Changes are offered only against the current list of tools.
- When a save is uncertain, the administrator can check it before trying again or returning
  to the integration.

## How to run or test it

Run the [editor tests](tool-policy.component.spec.ts) for saved policies and the [first
review](initial-review.spec.ts) for an unpublished integration.
