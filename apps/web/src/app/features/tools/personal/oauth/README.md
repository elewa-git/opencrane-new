# Sign in to a personal tool

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Personal connections](../README.md) › Sign in to a personal tool

**Connecting a tool by signing in**

Choose an app in My tools → **Review the provider and permissions** → Return and finish the sign-in

Some apps ask members to sign in on the provider's own site. Before leaving the page, a
member can see where they are being sent and what the app wants permission to do. That gives
them a fair chance to stop.

## What it is responsible for

Show the destination and requested permissions before leaving the page. Resume a pending
sign-in for the chosen app on return.

## Main files

The [sign-in component](personal-oauth.component.ts) sends choices from the
[form](personal-oauth.component.html) to the store.

## How it connects

The sign-in store checks the member's saved profile and picks up the pending sign-in for the
same app when they return.

The [sign-in store](../../../../../../state/tools/personal/oauth/personal-oauth.store.ts) checks the
profile. Its [scope descriptions](../../../../../../state/tools/personal/oauth/oauth-scopes.ts) explain
each permission without hiding the original name.

### Business logic

- The destination and requested permissions appear before the member leaves.
- Each permission is explained in plain words with its original name still visible.

## How to run or test it

Run the [sign-in tests](personal-oauth.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).
