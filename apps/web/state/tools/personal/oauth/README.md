# Provider sign-in

Track a member’s sign-in with an external provider for one tool.

## What it is responsible for

Describe the permissions the provider requests and match a returning sign-in to the same
tool and profile.

## Main files

The [sign-in store](personal-oauth.store.ts) checks responses. The [scope
descriptions](oauth-scopes.ts) explain known permissions and identify write access.

## How it connects

The [sign-in screen](../../../../src/app/features/tools/personal/oauth/README.md) shows the
destination and permissions so the member can decide whether to continue.

## How to run or test it

Run the [provider tests](personal-oauth.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
