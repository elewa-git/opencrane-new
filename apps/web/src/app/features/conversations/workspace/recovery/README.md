# Conversation recovery notice

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Conversation recovery notice

**Recovering an interrupted chat**

Lose the connection → **See what is being checked** → See whether confirmation resumed

A dropped connection can leave someone unsure whether their last reply was saved. This
notice tells them when confirmation stopped or resumed while the workspace checks.

## What it is responsible for

Show when confirmation stopped or resumed. Treat a lost computer separately
from a temporary interruption to the chat connection.

## Main files

The [notice](recovery-notice.component.ts) formats the supplied times.
Its [template](recovery-notice.component.html) displays the matching status.

## How it connects

The workspace reads the recovery state from the session and gives the notice the times and
status to display.

The [workspace](../workspace.component.ts) reads recovery state from the
[session](../../../../../../state/conversations/session/chat-session.store.ts). The notice
receives the current times and flags and does not make requests.

### Business logic

```mermaid
flowchart TD
  decision{"Was the computer lost?"} -->|Yes| yesPath["Show lost computer"]
  decision -->|No| noPath["Show connection interruption"]
```

- A lost computer has its own status, separate from a temporary interruption to the chat
  connection.
- The notice only displays information and makes no requests itself.

## How to run or test it

Run the [session checks](../session/README.md) to cover interruption, lost
output and a connection that resumes.
