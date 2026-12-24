# Chat setup choices

Name the account and service issues that can keep personal chat unavailable.

## What it is responsible for

Read the issue names from the shared chat contract. Let each screen decide how to
explain an issue or when to try again.

## Main files

- [Setup choices](chat-setup.types.ts) supply the saved issue and member role for a setup notice.

## How it connects

The [assignment store](../../../../state/conversations/personal/README.md) checks the same
issues as the usage controls. The [chat setup element](../../elements/chat/README.md) shows the issue supplied by
[Welcome](../../features/agents/welcome/chat/README.md) or the
[workspace](../../features/conversations/workspace/README.md).

## How to run or test it

Run the [personal setup tests](../../features/conversations/workspace/welcome/personal-chat-setup.spec.ts)
from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include=src/app/features/conversations/workspace/welcome/personal-chat-setup.spec.ts
```
