# Browser cookie headers

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Browser cookie headers

**Signing in to OpenCrane**

Return from signing in → **Store a protected session cookie** → Check it on the next visit

## What this is

After someone signs in, their browser needs to prove it on every later visit. Cookies carry
that proof, and this library reads, sets and clears them. A browser can send an expired
cookie and a valid one under the same name, so both are kept for checking.

## Where it fits

This [Auth](../README.md) library runs inside [Server](../../../apps/server/README.md).
The [sign-in routes](../../../apps/server/src/auth/README.md) and
[personal tool connections](../../../apps/server/src/integrations/personal/README.md)
use the same rules for cookie headers. The [session reader](../sessions/src/session.ts)
checks the contents of each session cookie. This package only handles the
header text. It needs no network connection, keys or database.

```mermaid
flowchart LR
  browser["Browser"] -->|Cookie| server["Server"]
  server -.-> headers["Auth<br/>Cookie headers"]
  server -.-> session["Auth<br/>Session checks"]
  session -.-> headers
  server -->|Set-Cookie| browser
```

### Business logic

```mermaid
flowchart TD
  decision{"Is at least one session cookie valid?"} -->|Yes| yesPath["The sign-in is recognised"]
  decision -->|No| noPath["The visitor is not signed in"]
```

- Browser protections are switched on by default whenever a cookie is prepared.
- Signing out clears the cookie at the path where it was set, which tells the browser to
  discard the session.
- This library handles header text only, and the session reader checks what each cookie
  contains.

## What it is responsible for

- Read all values with the requested name in the order they arrived.
- Prepare a cookie for a response, with browser protections on by default.
- Clear a cookie at the path where it was set.

## Processes it handles

When a person returns from signing in, Server sends a protected session to
the browser in a `Set-Cookie` header. On the next visit, the session reader
asks for every matching cookie and checks which one is valid. Signing out
tells the browser to discard the session.

## How to run or test it

Prepare a response header that expires the session immediately.

```ts
import { clearCookie } from '@opencrane/auth-cookies';

const clearSession = clearCookie('__Host-oc_session');
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/auth-cookies
nice -n 10 npx vitest run --maxWorkers=1 libs/auth/cookies/test
```

## Where to read more

See the [header rules](README.robot.md), [implementation](src/README.md),
[examples](test/README.md) and [session checks](../main/README.robot.md).
