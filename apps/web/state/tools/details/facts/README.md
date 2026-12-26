# Integration checks

Report installation, account, permissions and availability separately on an integration
card.

## What it is responsible for

Show when a check was last made. Keep a paused tool visible and explain which checks are
missing while its catalogue changes.

## Main files

The [fact builder](integration-facts-map.ts) turns a register entry and the checked policy
into the four rows on the card.

The [fact types](integration-facts.types.ts) describe the checked rows on tool and model cards.

## How it connects

The [integration store](../integration-detail.store.ts) supplies both replies and their read
state. The card uses the same display states as other connection screens.

## How to run or test it

Run the [fact tests](integration-facts-map.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
