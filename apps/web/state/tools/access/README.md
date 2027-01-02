# Who can use an integration

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Who can use an integration

**Controlling access to tools**

Open an integration → **Review people and domains** → Confirm the access change

An administrator needs to know who can use a tool before changing that access. This part
reads the current people and assistants first. It also shows which web domains the
organisation permits.

## What it is responsible for

Read people and assistants before proposing a grant. Check the original request after an
uncertain save and keep private names out of stored retry details.

## Main files

The [audience store](tool-audience.store.ts) tracks grants and refusals.
The [editor types](tool-audience.types.ts) limit direct edits to people and assistants. The [access
explanation](tool-access-explanation.store.ts) checks a person and assistant together. The
[check states](tool-access.types.ts) distinguish missing details from revoked access. The
[domain store](web/web-domains.store.ts) saves the exact list the administrator reviewed.

## How it connects

The policy page uses it to choose the audience, and the integration details show access
checks and allowed domains.

The [grant choices](../../access/README.md) match the saved action to its receipt.
The [access checks](../../../../../libs/protocol/tools/access/README.md) read the
grants and the original command reference before Web updates the editor.
The [policy page](../../../src/app/features/tools/policy/README.md) chooses the audience.
[Integration details](../../../src/app/features/tools/integrations/README.md) display access
checks and allowed domains.

### Business logic

```mermaid
flowchart TD
  decision{"Was the save confirmed?"} -->|Yes| yesPath["Update the editor"]
  decision -->|No| noPath["Check original request"]
```

- Direct edits cover people and assistants only.
- An uncertain save is checked by its original request.
- Private names stay out of stored retry details.

## How to run or test it

Run the [access tests](access.store.spec.ts) for an incomplete list or expired access. The
[domain tests](web/web-domains.store.spec.ts) check the revision needed for a change.
