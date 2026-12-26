# Conversation recovery notice

Keep a member informed while the workspace checks the last saved reply.

## What it is responsible for

Show when confirmation stopped or resumed. Treat a lost computer separately
from a temporary interruption to the chat connection.

## Main files

The [notice](recovery-notice.component.ts) formats the supplied times.
Its [template](recovery-notice.component.html) displays the matching status.

## How it connects

The [workspace](../workspace.component.ts) reads recovery state from the
[session](../../../../../../state/conversations/session/chat-session.store.ts). The notice
receives the current times and flags and does not make requests.

## How to run or test it

Run the [session checks](../session/README.md) to cover interruption, lost
output and a connection that resumes.
