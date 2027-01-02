# The welcome page

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Setting up a personal assistant](../../README.md) › [Welcome survey, persona review and chat](../README.md) › The welcome page

**Finishing the welcome step**

Open welcome page → **Answer or continue** → See completed welcome

Members finish setup on this page. Those with an assistant answer a welcome question, while
those without one can choose Continue to workspace. Returning members see their saved
question or completed welcome.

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

### Business logic

```mermaid
flowchart TD
  decision{"Welcome completed?"} -->|Yes| yesPath["Show completed welcome"]
  decision -->|No| noPath["Keep welcome open"]
```

- The welcome question follows the assistant assignment recorded when welcome began.
- Saving an answer does not complete welcome until the worker confirms it.
- Members can archive or restore a completed conversation.

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Conversation tests](welcome-chat.component.spec.ts) cover setup,
returning to a saved question and completion with or without an assistant.
