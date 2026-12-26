# Access to a model

Check who may use one model and follow each grant or removal until its result is clear.

## What it is responsible for

Keep the original command reference during a lost reply. Clear private details on refusal
and ignore later replies for the previous model.

## Main files

The [access store](model-access.store.ts) follows the [grant states](model-access.types.ts).
The [recovery code](model-access-recovery.ts) checks the saved reference before offering
another change.

## How it connects

The [grant choices](../../../access/README.md) name actions and saved operations.
The [grant contracts](../../../../../../libs/protocol/models/access/README.md)
check replies before the store updates the page. The [access
editor](../../../../src/app/features/models/providers/access/model-access-editor.component.ts)
controls focus. The [setup store](setup/README.md) keeps checks separate for each enabled
model.

## How to run or test it

Run the [access
tests](../../../../src/app/features/models/providers/access/model-access-editor.component.spec.ts)
with the [provider suite](../README.md#how-to-run-or-test-it).
