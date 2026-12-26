# Saved account examples

Check how a replacement credential affects an existing choice.

## What it is responsible for

Prevent an account or identity tool change from silently reusing the earlier choice.

## Main files

[Personal account tests](personal-account.test.ts) supply independent profile and tool records.

## How it connects

The [checks](../src/personal.ts) run with saved events and a controlled tool policy.
[OAuth tests](../../../../models/main/test/oauth-selection.test.ts) cover a sign-in with live services.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/selection/test` at the root.
