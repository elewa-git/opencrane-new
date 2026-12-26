# The private persona review

Show the description generated from the member’s saved answers.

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

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Review tests](persona-review.component.spec.ts) cover stale versions,
edits, approvals, restarts and loss of access.
