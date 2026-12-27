# Side conversation activation

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Side conversation tests](../README.md) › Side conversation activation

**Starting a side conversation**

Review the request → **Prepare message and limit** → Authorise the first turn

Before an assistant starts work in a side conversation, Server must use the message,
assistant and spending limit that were reviewed. These tests compare the prepared
conversation with the saved request and try changed or forged versions. A failure could
authorise work nobody reviewed or give a turn the wrong allowance. Setting aside an
allowance does not spend the money.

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

The side conversation rules pass the saved request to the budget checks, and the tests read
the allowance again after a retry.

The [side conversation rules](../../../../../../libs/conversations/main/src/turns/children/README.md)
connect the saved request in NATS to the [budget checks](../../../../../../libs/budgets/README.md).
These tests read the saved allowance after a retry.

## How to run or test it

With the [Server test services](../../../README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/activation/`.
