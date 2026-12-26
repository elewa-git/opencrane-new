# Shared chat controls

A member may finish Welcome before personal chat is available. The same
message explains what is missing when they return to the workspace.

## What it is responsible for

Show the next step for the member’s role. Ask the current page to check
again after a change. Only that page can start a new conversation.

## Main files

The [chat icons](icons/README.md) identify actions and session status throughout chat.

The [setup component](chat-setup.component.ts) selects the heading from the
[details](../../core/chat/chat-setup.types.ts) the page supplies.
Its [template](chat-setup.component.html) explains the next step and
[styles](chat-setup.component.css) fit the message to either page.

## How it connects

[Welcome](../../features/agents/welcome/chat/README.md) and the
[workspace](../../features/conversations/workspace/README.md) provide
the latest result and handle a request to check again.

## How to run or test it

Run the [workspace checks](../../features/conversations/workspace/welcome/personal-chat-setup.spec.ts)
and [welcome checks](../../features/agents/welcome/chat/welcome-chat.component.spec.ts)
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/personal-chat-setup.spec.ts' --include='**/welcome-chat.component.spec.ts'
```
