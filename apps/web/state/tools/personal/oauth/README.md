# Provider sign-in

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Personal tools](../README.md) › Provider sign-in

**Connecting a personal account**

Choose a tool → **Review the requested permissions** → Return from the provider

Some tools ask a member to sign in with an outside provider. Before leaving, the member
should know where they are going and what the provider is asking for, including any write
access. This step explains the request and tracks the sign-in for one tool.

## What it is responsible for

Describe the permissions the provider requests and match a returning sign-in to the same
tool and profile.

## Main files

The [sign-in store](personal-oauth.store.ts) checks responses. The [scope
descriptions](oauth-scopes.ts) explain known permissions and identify write access.

## How it connects

The [sign-in screen](../../../../src/app/features/tools/personal/oauth/README.md) shows the
destination and permissions so the member can decide whether to continue.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member continue?"} -->|Yes| yesPath["Go to the provider"]
  decision -->|No| noPath["Leave sign-in unstarted"]
```

- Known permissions are described, and write access is identified.
- A returning sign-in must match the same tool and profile.

## How to run or test it

Run the [provider tests](personal-oauth.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
