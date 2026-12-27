# Cookie header handling

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Browser cookie headers](../README.md) › Cookie header handling

**Signing in to OpenCrane**

Choose cookie name and lifetime → **Prepare or read the header** → Check each returned value

Signing in and connecting a personal tool both rely on cookies the browser sends back later.
This code prepares the header that sets each cookie and reads the values that arrive with
the next request.

## What it is responsible for

Keep duplicate cookie values in order and apply the browser protections
when setting or clearing a cookie.

## Main files

[Header helpers](cookies.ts) read `Cookie` and prepare `Set-Cookie` values.
[Cookie attributes](cookies.types.ts) describe the options callers can set.

## How it connects

The [session reader](../../sessions/src/session.ts) checks each returned value.
The [sign-in routes](../../../../apps/server/src/auth/routes.ts) and
[personal OAuth code](../../../../apps/server/src/integrations/personal/personal-oauth-context.ts)
choose names, paths and lifetimes. No network service runs here.

### Business logic

- Duplicate cookies stay in their original order so the session reader can check them all.
- Browser protections apply both when a cookie is set and when it is cleared.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/auth-cookies` at the root.
Check the [examples](../test/README.md) before changing a default.
