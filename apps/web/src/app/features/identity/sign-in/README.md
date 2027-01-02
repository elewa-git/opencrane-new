# Sign-in

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Identity](../README.md) › Sign-in

**Joining an organisation**

Open the start page → **Sign in with the company** → Open the workspace

People use their company account to enter OpenCrane, so their password is typed at the
sign-in service. These pages start that journey, show a short wait before the service opens
and explain what happened if sign-in is rejected.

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
| `sign-in.component.ts` | Manages focus and selects the rejection message. |
| [Sign-in store](../../../../../state/identity/sign-in/sign-in.store.ts) | Checks the session and welcome step and manages the handoff timer. |
| `sign-in.component.html`, `sign-in.component.css` | Draw the card, actions and sign-in states. |

## How it connects

The server checks the session and sends the person to Zitadel, the sign-in service, and a
successful sign-in brings them back to the start page.

[Page selection](../../../README.md) opens these views at `/`, `/signin/handoff` and
`/signin/rejected`. [Core](../../../core/README.md) supplies browser navigation.
[The server](../../../../../../server/README.md) handles session checks and sign-out, and redirects
to [Zitadel, the sign-in service](../../../../../../../GLOSSARY.md#zitadel-sign-in-service).
People enter their passwords there. The [sign-out form](../../../elements/README.md)
uses the [browser session](../../../../../state/identity/README.md) shared by all open pages.

### Business logic

```mermaid
flowchart TD
  decision{"Was sign-in accepted?"} -->|Yes| yesPath["Return to start page"]
  decision -->|No| noPath["Explain and offer retry"]
```

- The wait before company sign-in can be cancelled.
- Email sign-in is unavailable, and its field cannot be submitted.
- A rejected person sees a fixed, safe explanation and can try again.
- An invitation link changes the wording on the page but grants no membership by itself.
- A signed-in person can open the workspace, visit organisation integrations or sign out.
  Other tabs are told to clear protected content before sign-out.

## How to run or test it

The [store tests](../../../../../state/identity/sign-in/sign-in.store.spec.ts) cover
late replies, cancellation and disabled welcome setup. Run the screen tests
from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/identity/sign-in/*.spec.ts'
```
