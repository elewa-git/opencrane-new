# The welcome page

Show a returning member their saved question or completed welcome.

## What it is responsible for

Display setup help when a personal assistant is unavailable. Keep the
answer field focused when a question opens. Offer archive and restore
actions for a completed conversation.

## Main files

[The component](welcome-chat.component.ts) forwards the draft and
submission. [The template](welcome-chat.component.html) selects the
available controls. [The styles](welcome-chat.component.css) adapt
the conversation to narrow screens.

## How it connects

[The chat and archive stores](../../../../../../state/onboarding/chat/README.md)
check access, receipt status and completion. [Persona review](../persona/README.md)
is available when the member still needs to approve a revision.

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Conversation tests](welcome-chat.component.spec.ts) cover setup,
returning to a saved question and completion with or without an assistant.
