# The private persona review

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Setting up a personal assistant](../../README.md) › [Welcome survey, persona review and chat](../README.md) › The private persona review

**Reviewing assistant instructions**

Finish welcome survey → **Review and approve text** → Continue to welcome chat

Members use this screen to check how their assistant will be told to work. It shows the
exact draft instructions, called a persona, created from their survey answers. They can
approve the text, edit it or restart the survey.

## What it is responsible for

Show the exact revision before approval. Let the member edit or restart
in a separate dialog and return keyboard focus after the dialog closes.

## Main files

[The component](persona-review.component.ts) forwards actions and formats
the saved approval time. [The template](persona-review.component.html)
presents the review and [focus helpers](persona-review-focus.ts) keep
keyboard navigation inside the active dialog.

## How it connects

The [review store](../../../../../../state/onboarding/persona/README.md)
loads revisions, holds unsaved edits and confirms changes.
A member can return to [the survey](../survey/README.md) or continue
to [welcome chat](../chat/README.md).

### Business logic

- Only the member can approve their assistant's draft instructions.
- Editing and restarting use a separate dialog that keeps keyboard navigation inside until
  it closes.

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Review tests](persona-review.component.spec.ts) cover stale versions,
edits, approvals, restarts and loss of access.
