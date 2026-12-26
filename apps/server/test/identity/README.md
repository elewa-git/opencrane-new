# Sign-in and session checks

Check who may start and use a signed-in session.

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

[Server authentication](../../src/auth/README.md) checks the session. The tests supply the
installation and caller.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity
```
