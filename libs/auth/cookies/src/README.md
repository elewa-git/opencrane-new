# Cookie header handling

Prepare and read HTTP headers for sign-in and personal tool connections.

## What it is responsible for

Keep duplicate cookie values in order and apply the browser protections
when setting or clearing a cookie.

## Main files

[Header helpers](cookies.ts) read `Cookie` and prepare `Set-Cookie` values.
[Cookie attributes](cookies.types.ts) describe the options callers can set.

## How it connects

The [session reader](../../main/src/session.ts) checks each returned value.
The [sign-in routes](../../../../apps/server/src/auth/routes.ts) and
[personal OAuth code](../../../../apps/server/src/integrations/personal/personal-oauth-context.ts)
choose names, paths and lifetimes. No network service runs here.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/auth-cookies` at the root.
Check the [examples](../test/README.md) before changing a default.
