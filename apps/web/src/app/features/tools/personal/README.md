# Personal connections

From My tools, a member opens an app to connect their own account, choose
which assistants can use it and review the rules for that app’s tools.
A successful account check alone gives an assistant no new permission.

## What it is responsible for

- Find an app by name, follow a link from chat or ask for a missing app.
- Review a saved connection and check the original request if a revocation reply is lost.
- Explain the sign-in destination and requested permissions before a member continues.
- Clear a typed key before the request and show only a checked account on return.
- Keep the last confirmed assistant choices visible while a save is in progress.
- Recover a missing reply by its original reference without resending the command.
- Save Ask or Block for a named tool against its last confirmed revision.

## Main files

| Screen | What a member can do |
| --- | --- |
| [Notice in chat](notice/personal-connection-notice.component.ts) | See what the selected assistant needs and open the right app without losing a draft. |
| [My tools](my-tools.component.ts) | Find an app, ask for one or open the matching connection from chat. |
| [Saved profiles](connections/tool-connections.component.ts) | Inspect an account and review its local revocation. |
| [Connect with a key](credentials/personal-key.component.ts) | Verify a key, check the account and choose it explicitly. |
| [Sign in with the app](oauth/personal-oauth.component.ts) | Check the provider, review scopes and resume a sign-in. |
| [Assistant choices](credentials/key-assistants.component.ts) | Choose assistants for the selected profile. |
| [Tool permissions](permissions/tool-permissions.component.ts) | Check the organisation's rules and save a personal choice. |

## How it connects

[Personal settings](../../account/README.md) links to My tools at
`/account/tools`. The [catalogue store](../../../../../state/tools/personal/my-tools.store.ts)
filters the apps for that member. The [connection store](../../../../../state/tools/personal/connections/tool-connections.store.ts)
loads the chosen profile and follows one revocation attempt by its reference.
The [notice store](../../../../../state/tools/personal/personal-connection-notice.store.ts)
checks which connections the selected assistant needs. Leaving chat cancels
the request and clears private names.
The page closes the review dialog on a refusal and restores focus after cancellation.
[Protocol](../../../../../../../libs/protocol/main/README.md) defines the
connection settings and saved replies. The [key store](../../../../../state/tools/personal/credentials/personal-key.store.ts)
reads and clears the password field through the form. The
[sign-in store](../../../../../state/tools/personal/oauth/personal-oauth.store.ts) checks the
same server and profile on return. [Sign-in descriptions](../../../../../state/tools/personal/oauth/oauth-scopes.ts)
explain the requested permissions while keeping the original scope names visible.
The [assistant store](../../../../../state/tools/personal/credentials/key-assistants.store.ts)
checks which assistants the member can start. The
[permissions store](../../../../../state/tools/personal/tool-permissions.store.ts)
keeps the saved choice for each tool.
See the [key API](../../../../../../../docs/api/personal-keys.md) and
[sign-in API](../../../../../../../docs/api/personal-oauth.md) for the server checks.

## How to run or test it

The tests intercept requests and check the original reference after a lost reply.
The [command checks](../../../../../test/support/tools/personal-tool-commands.ts) require the assistant
list even when empty and the profile version when someone revokes a connection.
Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/personal/**/*.spec.ts'
```
