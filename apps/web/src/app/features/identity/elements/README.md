# Ending a browser session

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Identity](../README.md) › Ending a browser session

**Leaving OpenCrane**

Finish working → **Sign out** → Browser session ends

Someone using OpenCrane in several tabs needs all of them to stop receiving private updates
when they leave. This shared button tells the other tabs first, then asks the server to end
the session.

## What it is responsible for

Tell the other tabs to stop private updates, then submit the sign-out
form to the server. Let the browser handle the response.

## Main files

The [sign-out component](../elements/sign-out.component.ts) supplies the form
and calls the browser session when the member submits it.

## How it connects

The sign-in and invitation pages use the same button, as do settings pages, so signing out
works alike in each place.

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
