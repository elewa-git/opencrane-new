# Matching a credential to a tool call

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Credential release checks](../README.md) › Matching a credential to a tool call

**Using a connected account in a tool call**

Rebuild the member's choice → **Compare it with the request** → Caller checks permission and records release

An approval covers one particular request from an agent. This code checks that the recorded
decision and chosen account still belong to that request before a credential is released.

## What it is responsible for

Reject a different caller, tool, release, selection or saved profile.
Record the receipt after the caller's live access check passes.

## Main files

- [credential-release.ts](credential-release.ts) reads the saved evidence and records the receipt.
- [credential-release.types.ts](credential-release.types.ts) describes the live checks the caller supplies.
- [decision.ts](decision.ts) checks the time limit, tool decision and company approval.
- [account.ts](account.ts) checks the selection, connection and account details.
- [refusal.ts](refusal.ts) stops the request without exposing private account data.

## How it connects

The [credential broker](../../broker/README.md) supplies the live access check and delivers the
credential.
[History](../../history/README.md) rebuilds the member’s choice.
[Registration](../../registration/README.md) identifies the reviewed server.

### Business logic

- A different caller, tool, release, selection or saved profile leads to a refusal.
- Time limits and company approval are checked as part of the decision.
- A refusal stops the request without exposing private account details.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
