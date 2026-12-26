# Matching a credential to a tool call

Keep the recorded decision and the selected account tied to the request that
the agent made.

## What it is responsible for

Reject a different caller, tool, release, selection or saved profile.
Leave permission checks and the final write to the caller.

## Main files

- [decision.ts](decision.ts) checks the time limit, tool decision and company approval.
- [account.ts](account.ts) checks the selection, connection and account details.
- [refusal.ts](refusal.ts) stops the request without exposing private account data.

## How it connects

[Models](../../../../models/main/src/credential-release.ts) supplies the events.
[History](../../history/README.md) rebuilds the member’s choice.
[Registration](../../registration/README.md) identifies the reviewed server.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
