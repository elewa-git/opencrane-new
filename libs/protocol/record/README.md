# Record messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Record messages

**Understanding what happened to a saved action**

Save an action → **Describe the evidence a reader may see** → Show the action's progress

A decision, a reported result and a charge for the same action may arrive at different
times. These messages give the website a safe way to explain what is known so far. They
cover save receipts, record references and history, while keeping private event contents out
of replies.

## What it is responsible for

Define the public fields the website can use to explain a recorded change.
Keep private event contents out of the reply.

## Main files

The [receipts package](receipts/README.md) confirms that a change has a saved position.
An upload also needs a file id.

[Identifiers](ids/README.md) checks references from links, form fields
and browser storage before Web sends a request.

[History](history/README.md) checks search filters, entries and pages of
evidence for one entry.

## How it connects

Projections reads the saved facts, Server checks the reader's access and the website checks
each reply before showing it.

[Projections](../../projections/audit/history/src/audit.ts) reads the saved facts.
[Server](../../../apps/server/src/audit/routes.ts) checks the reader's access.
[Web](../../../apps/web/state/record/README.md) checks each reply before showing it.

### Business logic

- A receipt needs a saved position, and an upload receipt also needs a file ID.
- References from links, forms and browser storage are checked before a request is sent.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/history/test` at the root.
