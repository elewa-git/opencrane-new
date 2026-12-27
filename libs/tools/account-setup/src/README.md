# Account setup source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Personal account setup](../README.md) › Account setup source

**Connecting a personal account**

Read the installed settings → **Open the private store once** → Give each form its own operations

A form that saves a key has no need to read everyone's saved credentials. When Server
starts, this code opens the optional store once and separates key submission, sign-in
consent and renewal. The ability to read credentials stays private to the workers that
already use it.

## What it is responsible for

Open the optional store once. Preserve the store receiver and keep
credential readers private to their existing workers.

## Main files

- [Opening the store](open.ts) separates key submission, consent and renewal.
- [Types](open.types.ts) describe what a caller can supply and receive.
- [Consent](consent.ts) selects only the operations for a sign-in attempt.

## How it connects

Server calls this code during startup, passes the results to its forms and asks the accounts
package to start renewal.

[Secrets](../../../secrets/README.md) opens the configured file.
[Accounts](../../accounts/README.md) starts renewal when Server requests it.
[Gateway](../../../../apps/agent-gateway/README.md) handles approved tool calls.

### Business logic

- The consent form receives only the operations needed for a sign-in attempt.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
