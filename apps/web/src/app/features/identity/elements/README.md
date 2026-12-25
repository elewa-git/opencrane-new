# Ending a browser session

The sign-out button works the same way on a settings page and at the
end of an invitation.

## What it is responsible for

Tell the other tabs to stop private updates, then submit the sign-out
form to the server. Let the browser handle the response.

## Main files

The [sign-out component](../elements/sign-out.component.ts) supplies the form
and calls the browser session when the member submits it.

## How it connects

[Browser session](../../../../../state/identity/browser-session.store.ts) notifies
the other tabs. [Server](../../../../../../server/README.md) ends the session.
[Sign-in](../sign-in/README.md) and
[invitations](../../people/invitations/README.md) use the same control.

## How to run or test it

Run the [form check](../sign-in/sign-in.component.spec.ts)
and [tab checks](../../../../../state/identity/browser-session.store.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/sign-in.component.spec.ts' --include='../state/identity/browser-session.store.spec.ts'
```
