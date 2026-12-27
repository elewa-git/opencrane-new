# Sign-in and session checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Sign-in and session checks

**Signing in to an organisation**

Sign in → **Check the session** → Use or leave the organisation

Every request from a signed-in member depends on Server knowing who they are and whether
their session is still valid. These tests follow sign-in through to live connections and
requests that change data. A failure could mean an expired session keeps working, an
unexpected website opens a connection or credentials appear in the logs.

## What it is responsible for

Follow a member through login, check that credentials stay out of logs and verify access on
socket and write requests.

## Main files

- [auth-flow.test.ts](auth-flow.test.ts)
- [auth-logging.test.ts](auth-logging.test.ts)
- [email-admission.test.ts](email-admission.test.ts)
- [WebSocket upgrades](websocket-auth.test.ts) check the exact browser origin,
  session expiry and heartbeat limits before the listener accepts a connection.
- [write-routes.test.ts](write-routes.test.ts)
- [Account details](account/README.md)
- [First owner claim](bootstrap/README.md)
- [Session access and sign-out](sessions/README.md)
- [Welcome and personal access](welcome/README.md)

## How it connects

The tests supply an installation and a caller, then check how Server's authentication
accepts or refuses each request.

[Server authentication](../../src/auth/README.md) checks the session. The tests supply the
installation and caller.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity
```
