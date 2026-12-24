# Sign in to a personal tool

Help a member decide whether to sign in with an external provider.

## What it is responsible for

Show the destination and requested permissions before leaving the page. Resume a pending
sign-in for the chosen app on return.

## Main files

The [sign-in component](personal-oauth.component.ts) sends choices from the
[form](personal-oauth.component.html) to the store.

## How it connects

The [sign-in store](../../../../../../state/tools/personal/oauth/personal-oauth.store.ts) checks the
profile. Its [scope descriptions](../../../../../../state/tools/personal/oauth/oauth-scopes.ts) explain
each permission without hiding the original name.

## How to run or test it

Run the [sign-in tests](personal-oauth.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).
