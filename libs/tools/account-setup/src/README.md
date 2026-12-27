# Account setup source

Choose the account operations supplied to Server.

## What it is responsible for

Open the optional store once. Preserve the store receiver and keep
credential readers private to their existing workers.

## Main files

- [Opening the store](open.ts) separates key submission, consent and renewal.
- [Types](open.types.ts) describe what a caller can supply and receive.
- [Consent](consent.ts) selects only the operations for a sign-in attempt.

## How it connects

[Secrets](../../../secrets/README.md) opens the configured file.
[Accounts](../../accounts/README.md) starts renewal when Server requests it.
[Gateway](../../../../apps/agent-gateway/README.md) handles approved tool calls.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
