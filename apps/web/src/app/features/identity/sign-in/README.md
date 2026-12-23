# Sign-in

This folder shows the website's sign-in card, the short wait before company sign-in opens and a clear rejection page. A signed-in person can open the workspace, visit organisation integrations or sign out.

## What it is responsible for

- Checks the current session on the home page.
- Tells other tabs to clear protected content before the sign-out form leaves the page.
- Opens single sign-on through the company sign-in service after a cancellable wait.
- Explains that email sign-in is unavailable; the email field cannot submit.
- Shows a fixed, safe explanation when sign-in is rejected and offers another attempt.
- Shows invitation wording when a link contains an invitation, without granting membership.

Successful sign-in returns to the start page, where the person can open the workspace.

## Main files

| File | What it does |
| --- | --- |
| `sign-in.component.ts` | Read the session, manage the handoff timer and select rejection messages. |
| `sign-in.component.html`, `sign-in.component.css` | Draw the card, actions and sign-in states. |

## How it connects

[Page selection](../../../README.md) opens these views at `/`, `/signin/handoff` and
`/signin/rejected`. [Core](../../../core/README.md) supplies browser navigation.
[The server](../../../../../../server/README.md) handles session checks and sign-out, and redirects
to [Zitadel, the sign-in service](../../../../../../../GLOSSARY.md#zitadel-sign-in-service).
People enter their passwords there. The [sign-out form](../../../elements/README.md)
uses the [browser session](../../../../../state/identity/README.md) shared by all open pages.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/identity/sign-in/*.spec.ts'
```
