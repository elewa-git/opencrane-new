# Saved account examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal account selection](../README.md) › Saved account examples

**Using a connected account in a tool call**

Member chooses an account → **Test changes to that account** → Test OAuth with live services

Replacing a key can change which account a tool would act for. These tests show how a
replacement affects the choice a member has already made. A failure could mean that an
assistant might use an account the member never picked, or that a valid choice is being
rejected.

## What it is responsible for

Prevent an account or identity tool change from silently reusing the earlier choice.

## Main files

[Personal account tests](personal-account.test.ts) supply independent profile and tool records.

## How it connects

Developers run them with saved events and a controlled tool policy, while separate OAuth
tests cover sign-in with live services.

The [checks](../src/personal.ts) run with saved events and a controlled tool policy.
[OAuth tests](../../../../../tests/integration/models/account-selection/test/oauth-selection.test.ts) cover a sign-in with live services.

### Business logic

- A changed account or identity tool must never silently reuse the earlier choice.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/selection/test` at the root.
