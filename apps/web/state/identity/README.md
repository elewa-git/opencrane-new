# Identity in the browser

The browser shares one session across pages. The first owner can claim the
installation using a one-time code.
This folder keeps the result and any suggested display name for the current visit.

## What it is responsible for

- End private delivery when another tab signs out or a returning tab loses access.
- Check whether the form can open and suggest a name from the signed-in account.
- Show sign-in again when the current session has ended.
- Wait for a confirmed first owner before offering links to the next steps.

## Main files

[BrowserSession](browser-session.ts) lives until the application closes. It
checks access when a tab returns, holds private replies during the check
and tells listeners to stop if access ends.

[ClaimStore](claim.store.ts) reads the current session without using a cached
reply. It sends the submitted details and keeps the result. The code never
enters a signal or browser storage.

## How it connects

The [sign-out button](../../src/app/elements/README.md) tells the current tab
and other tabs to stop before submitting the form. The
[live connection](../../src/app/core/README.md) stops on sign-out.

The [claim page](../../src/app/features/identity/claim/README.md) clears the code
from the field before it asks the store to submit the form.
[Protocol](../../../../libs/protocol/main/README.robot.md#identity) checks the
replies. [Server](../../../server/README.md) decides whether the person can claim.

## How to run or test it

Run the [store tests](claim.store.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/identity/*.spec.ts'
```
