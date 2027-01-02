# Chat setup choices

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Browser helpers](../README.md) › Chat setup choices

**Starting personal chat**

Finish the welcome steps → **Identify what blocks chat** → Read the setup notice

A member may finish Welcome while an account or service issue still prevents personal chat.
This folder gives each of those issues a shared name, so different screens can recognise the
same problem.

## What it is responsible for

Read the issue names from the shared chat contract. Let each screen decide how to
explain an issue or when to try again.

## Main files

- [Setup choices](chat-setup.types.ts) supply the saved issue and member role for a setup notice.

## How it connects

The assignment store checks these issues, and the setup message shows the relevant one on
the welcome page or in the workspace.

The [assignment store](../../../../state/conversations/personal/README.md) checks the same
issues as the usage controls. The [chat setup element](../../elements/chat/README.md) shows the issue supplied by
[Welcome](../../features/agents/welcome/chat/README.md) or the
[workspace](../../features/conversations/workspace/README.md).

### Business logic

- The issue names come from the shared chat contract.
- Each screen decides how to explain an issue and when to try again.

## How to run or test it

Run the [personal setup tests](../../features/conversations/workspace/welcome/personal-chat-setup.spec.ts)
from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/welcome/personal-chat-setup.spec.ts
```
