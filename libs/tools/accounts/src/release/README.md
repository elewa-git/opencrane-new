# Private tool credentials

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Source](../README.md) › Private tool credentials

**Keeping connected accounts up to date**

Operator changes sign-in settings → **Read settings and retain earlier tokens** → Remove private copies after expiry

An operator may change how a tool signs people in, and the next account check needs those
new settings. Renewal can also leave an earlier access token that is still valid. This code
reads the current settings and keeps that token privately until it expires, so it remains
available for revocation.

## What it is responsible for

Read the current operator settings for one tool server. Keep earlier access
tokens available for revocation until they expire. Never return them to a member.

## Main files

- [oauth-configuration-file.ts](oauth-configuration-file.ts) checks the entry before returning it.
- [oauth-access-expiry.ts](oauth-access-expiry.ts) checks the original account and expiry.
- [oauth-retained-access.ts](oauth-retained-access.ts) keeps one private copy until expiry.
- [oauth-revoke-material.ts](oauth-revoke-material.ts) finds the exact copies to revoke.

## How it connects

Server and its models process supply the settings file, and renewal stores the earlier token
before old credentials are retired.

[Server](../../../../../apps/server/src/main.ts) and its
[models process](../../../../../apps/server/src/models-main.ts) supply the file path.
An unreadable file leaves the settings unavailable.
[Renewal](../oauth/oauth-refresh-save.ts) uses [Secrets](../../../../secrets/README.md)
to store the earlier access token before retiring the old credentials.
[Cleanup](../connection-reconciliation.ts) checks the exact account
and expiry before removing the copy. The [revocation worker](../oauth/oauth-revoke-worker.ts)
can retrieve it for the provider. That worker runs only in tests.

### Business logic

```mermaid
flowchart TD
  decision{"Has the retained token expired?"} -->|Yes| yesPath["Check the account, then remove the copy"]
  decision -->|No| noPath["Keep the private copy"]
```

- Cleanup checks the exact account and expiry before removing a copy.
- Tokens are never returned to a member. The worker that revokes them at the provider runs
  only in tests.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/connections/profiles/personal-connection-setup.test.ts`
from the repository root.
Run `nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts -t 'retained access'`
to check expiry of the retained copies.
