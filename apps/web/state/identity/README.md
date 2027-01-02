# Identity in the browser

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Identity in the browser

**Joining and signing in**

Sign in → **Check the session** → Open the next page

People often have the website open in several tabs, and all of them need to respond when a
session ends. This part of the website checks who is signed in and where they should go
next. It also lets the first owner claim a new installation with a one-time code.

## What it is responsible for

- Check the next page after sign-in and cancel the redirect when a person leaves.
- End private delivery when another tab signs out or a returning tab loses access.
- Check whether the form can open and suggest a name from the signed-in account.
- Show sign-in again when the current session has ended.
- Wait for a confirmed first owner before offering links to the next steps.

## Main files

[SignInStore](sign-in/README.md) reads the session once on the home screen.
It checks the [saved welcome step](../onboarding/README.md#entry-after-sign-in)
for a signed-in person. The [handoff page](../../../../libs/protocol/identity/sessions/src/sign-in.ts) uses a timer instead of a session read.

[BrowserSessionStore](browser-session.store.ts) lives until the application closes. It
checks access when a tab returns, holds private replies during the check
and tells listeners to stop if access ends. A message from another tab
ends private delivery only when it is the exact sign-out message.

[ClaimStore](claim.store.ts) reads the current session without using a cached
reply. It sends the submitted details and keeps the result. The code never
enters a signal or browser storage. The [claim page states](claim.types.ts)
let the form and store agree on when to show the next steps. A lost reply
keeps the outcome uncertain until the server confirms the claim.

## How it connects

The sign-in card, claim page and sign-out button use the result to choose a page or stop
private messages.

The [sign-out button](../../src/app/elements/README.md) tells the current tab
and other tabs to stop before submitting the form. The
[live connection](../../src/app/core/README.md) stops on sign-out.

The [claim page](../../src/app/features/identity/claim/README.md) clears the code
from the field before it asks the store to submit the form.
[Protocol](../../../../libs/protocol/identity/sessions/README.robot.md) checks the
replies. [Server](../../../server/README.md) decides whether the person can claim.

### Business logic

```mermaid
flowchart TD
  decision{"Is the session still valid?"} -->|Yes| yesPath["Continue to the next page"]
  decision -->|No| noPath["Show sign-in again"]
```

- Signing out in one tab ends private delivery in the others.
- A returning tab holds private replies until its access is checked.
- The claim code is never kept in browser storage.
- A lost claim reply stays uncertain until the server confirms the first owner.

## How to run or test it

Run the [sign-in](sign-in/sign-in.store.spec.ts), [returning tab](browser-session.store.spec.ts)
and [claim](claim.store.spec.ts) tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/identity/**/*.spec.ts'
```
