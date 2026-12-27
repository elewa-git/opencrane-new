# Identity replies

The browser needs a sign-in check before it can open a private page or
offer to set up a new installation.

## What it is responsible for

Keep the account details a page needs separate from the check that a
session still exists.

## Main files

[Sessions](sessions/README.md) checks the sign-in reply and the result
of a claim for first ownership. It also names the sign-in pages and
the reasons a browser can show after a rejected attempt.

## How it connects

[Web](../../../apps/web/state/identity/README.md) reads these messages.
[Auth](../../auth/README.md) checks the session on the server. A reply
that passes the browser's checks cannot grant access by itself.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/identity/sessions/test` at the root.
