# Reviewing an assistant persona

Keep the member’s own edits beside the revision being reviewed.

## What it is responsible for

Load the saved answers and revision before allowing approval.
Keep edits after a conflict, and check an uncertain command before
sending a new one. A restart requires a separate confirmation.

## Main files

[The review store](persona-review.store.ts) checks generation, edits,
approval and restart with [Persona](../../../../../libs/protocol/agents/persona/README.md). The same sender checks access for each action.
The status check reuses the matching receipt check and sends no edits.
[Revision modes](../../../../../libs/protocol/agents/survey/src/choices.ts) distinguish a draft from an edit.
[Review states](persona-review.types.ts) match
each pending action to its status screen. [Draft checks](persona-edit-text.ts)
explain invalid text.

## How it connects

[The review page](../../../src/app/features/agents/welcome/persona/README.md)
handles focus. [Progress](../progress/README.md) supplies the current
revision. [Requests](../requests/README.md) sends changes to Server.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Store tests](persona-review.store.spec.ts) cover private edits and
closing a review while a read is pending.
