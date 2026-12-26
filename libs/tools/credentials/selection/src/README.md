# Checking the member's account

Compare the profile with the member's original choice before using a tool.

## What it is responsible for

Require matching account evidence for both personal keys and OAuth sign-ins.

## Main files

[Personal accounts](personal.ts) checks the saved identity and current review.
[Original revision](profile-revision.ts) rebuilds the account before later renewals.
[OAuth](oauth.ts) checks the issuer, settings and scopes.
[Account types](selection.types.ts) describe the choice, call details and renewal callback.

## How it connects

[Profile history](../../history/src/README.md) rebuilds the selected generation.
[Tool review](../../../review/README.md) checks the saved policy.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/tools-credentials-selection`.
