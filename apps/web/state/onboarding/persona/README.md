# Reviewing an assistant persona

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Welcome state](../README.md) › Reviewing an assistant persona

**Reviewing draft instructions in browser**

Load current instructions → **Edit, approve or restart** → Show server result

Members need to see the current version of their assistant's instructions before approving
it. This browser code loads that version and holds any unsaved edits. If a newer version is
saved elsewhere, the member's own edits stay beside it.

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

### Business logic

- The member can approve only after their saved answers and current instructions have
  loaded.
- The server decides whether to accept an edit, approval or restart.
- If the result is unclear, the browser checks whether the change was saved before sending
  another.
- Restarting the survey needs a separate confirmation.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Store tests](persona-review.store.spec.ts) cover private edits and
closing a review while a read is pending.
