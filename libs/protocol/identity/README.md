# Identity replies

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Identity replies

**Signing in to OpenCrane**

Person opens a private page → **Browser checks the identity reply** → Web chooses the next page

Before opening a private page, the browser needs to know whether someone is signed in. A new
installation also needs a way to claim its first owner. These checks help the browser read
both kinds of reply.

## What it is responsible for

Keep the account details a page needs separate from the check that a
session still exists.

## Main files

[Sessions](sessions/README.md) checks the sign-in reply and the result
of a claim for first ownership. It also names the sign-in pages and
the reasons a browser can show after a rejected attempt.

## How it connects

Web reads the messages to choose a page or explain a rejected attempt, while Auth checks the
session on the server.

[Web](../../../apps/web/state/identity/README.md) reads these messages.
[Auth](../../auth/README.md) checks the session on the server. A reply
that passes the browser's checks cannot grant access by itself.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reply confirm a sign-in?"} -->|Yes| yesPath["Continue to the access checks"]
  decision -->|No| noPath["Keep the private page closed"]
```

- Checking that a session exists is separate from reading the account details a page needs.
- A reply that passes the browser's checks grants no access by itself.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/identity/sessions/test` at the root.
