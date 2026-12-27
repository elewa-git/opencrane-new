# Browser cookie headers

## What this is

Read browser cookies and set or clear them for sign-in and personal connections.
A browser can send two values with the same name. Keeping both lets the session
reader recognise a valid sign-in even if the other cookie has expired.

## Where it fits

This [Auth](../README.md) library runs inside [Server](../../../apps/server/README.md).
The [sign-in routes](../../../apps/server/src/auth/README.md) and
[personal tool connections](../../../apps/server/src/integrations/personal/README.md)
use the same rules for cookie headers. The [session reader](../main/src/session.ts)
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
