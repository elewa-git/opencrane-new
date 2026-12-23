# Personal connections

From My tools, a member opens an app to connect their own account, choose
which assistants can use it and review the rules for that app’s tools.
A successful account check alone gives an assistant no new permission.

## What it is responsible for

- Explain the sign-in destination and requested permissions before a member continues.
- Clear a typed key before the request and show only a checked account on return.
- Keep the last confirmed assistant choices visible while a save is in progress.
- Recover a missing reply by its original reference without resending the command.
- Save Ask or Block for a named tool against its last confirmed revision.

## Main files

| Screen | What a member can do |
| --- | --- |
| [Connect with a key](personal-key.component.ts) | Verify a key, check the account and choose it explicitly. |
| [Sign in with the app](personal-oauth.component.ts) | Check the provider, review scopes and resume a sign-in. |
| [Assistant choices](key-assistants.component.ts) | Choose assistants for the selected profile. |
| [Tool permissions](tool-permissions.component.ts) | Check the organisation's rules and save a personal choice. |

## How it connects

[My tools](../../../settings/README.md) opens each panel for the selected app.
[Protocol](../../../../../../../libs/protocol/main/README.md) defines the
connection settings and saved replies. The [key store](../../../../../state/tools/personal-key.store.ts)
reads and clears the password field through the form. The
[sign-in store](../../../../../state/tools/personal-oauth.store.ts) checks the
same server and profile on return. [Sign-in descriptions](../../../../../state/tools/oauth-scopes.ts)
explain the requested permissions while keeping the original scope names visible.
The [assistant store](../../../../../state/tools/key-assistants.store.ts)
checks which assistants the member can start. The
[permissions store](../../../../../state/tools/tool-permissions.store.ts)
keeps the saved choice for each tool.
See the [key API](../../../../../../../docs/api/personal-keys.md) and
[sign-in API](../../../../../../../docs/api/personal-oauth.md) for the server checks.

## How to run or test it

The tests intercept requests and check the original reference after a lost reply.
Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/personal/*.spec.ts'
```
