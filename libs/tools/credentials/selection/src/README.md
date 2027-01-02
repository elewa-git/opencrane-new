# Checking the member's account

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal account selection](../README.md) › Checking the member's account

**Using a connected account in a tool call**

Rebuild the saved profile → **Compare it with the original choice** → Caller checks access and consent

Members can connect with a personal key or by signing in through OAuth. Either way, this
code confirms that the account behind a tool call is the one the member originally chose.

## What it is responsible for

Require matching account evidence for both personal keys and OAuth sign-ins.

## Main files

[Personal accounts](personal.ts) checks the saved identity and current review.
[Original revision](profile-revision.ts) rebuilds the account before later renewals.
[OAuth](oauth.ts) checks the issuer, settings and scopes.
[Account types](selection.types.ts) describe the choice, call details and renewal callback.

## How it connects

The accounts service and credential broker use these checks, which draw on the rebuilt
profile history and the saved tool review.

[Profile history](../../history/src/README.md) rebuilds the selected generation.
[Tool review](../../../review/README.md) checks the saved policy.

### Business logic

- Both connection methods need matching evidence of the account.
- The original account is worked out before later renewals are considered.
- OAuth sign-ins also need the right issuer, settings and scopes.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/tools-credentials-selection`.
