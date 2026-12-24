# Side conversation activation

Check that Server uses the reviewed message, assistant and spending limit
when it prepares a new conversation.

## What it is responsible for

Verify that the first input matches the saved request. Refuse a changed
activation before it can authorise work. Allocating a limit for the turn
does not spend the money.

## Main files

- [Activation cases](activation-cases.ts) name the fields and access changes
  these tests vary. [Wire examples](../wire-examples.ts) keep expected events
  independent of the application.
- [First input](child-first-input.test.ts) checks the copy of the original message.
- [Activation](child-activation.test.ts) checks saved details and a repeated request.
- [Preparation](child-root-preparation.test.ts) checks the model and Computer
  before allocating a limit.
- [Turn budget](child-root.test.ts) checks the saved allowance and rejects
  a forged activation.

## How it connects

The [side conversation rules](../../../../../../libs/conversations/main/src/turns/children/README.md)
connect the saved request in NATS to the [budget checks](../../../../../../libs/budgets/README.md).
These tests read the saved allowance after a retry.

## How to run or test it

With the [Server test services](../../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/activation/`.
