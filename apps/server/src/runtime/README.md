# Server runtime

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Server runtime

**Starting and stopping the server**

Start with chosen settings → **Handle requests safely** → Finish work and shut down

People may still be connected when the server needs to stop, and their requests can contain
private details. This part gives account forms the operations they need and keeps private
details out of request logs. It also gives active requests time to finish.

## What it is responsible for

[Account setup](../../../../libs/tools/account-setup/README.md) supplies
[startup](../main.ts) with separate operations for the two forms. Keep the
profile lock bound to its database. The key form can stage a verified submission.
The OAuth form can complete a sign-in attempt. Member reads can check which
forms are available without receiving a store. If a form is disabled, its
route still checks membership when Server has a member directory.

Fastify sends request details to the logger. Keep the method, path, host
and remote port. Remove query strings before writing any log entry.

On the first signal, close each WebSocket and let HTTP requests finish
within the configured grace period. Run cleanup once. A missed deadline,
a second signal or failed cleanup makes the process exit with an error.

## Main files

- [Provider mode](provider-mode.ts) lets chat and personal sign-in agree on whether the
  installation requires managed providers and dedicated storage for grants.
- [Account settings](account-settings.ts) keep key submission and OAuth sign-in separate.
- [Request logging](logging.ts) configures the logger used by [Server](../server.ts).
- [Shutdown](shutdown.ts) listens for signals and drains the HTTP and WebSocket servers.

## How it connects

Server uses these settings when it registers its handlers, and startup supplies the
listeners, grace period and cleanup.

[Server](../server.ts) selects the operations for each form when Fastify registers
the handlers. [Profile routes](../integrations/profiles/profile-routes.ts) receive
only the settings used to check availability.
[Server startup](../main.ts) supplies the two servers, the grace period and
the cleanup function. [Redaction](../../../../libs/observability/redaction/README.md)
removes private details from the request address. The
[logger](../../../../libs/observability/main/README.md) checks the complete record.
[Telemetry](../telemetry/README.md) flushes pending traces during shutdown.

### Business logic

```mermaid
flowchart TD
  decision{"Requests finish within grace period?"} -->|Yes| yesPath["Clean up and exit"]
  decision -->|No| noPath["Exit with an error"]
```

- Key submission and account sign-in have separate operations, and either form can be
  disabled.
- Everything after the question mark in a web address is removed before a request is logged.
- A missed deadline, second stop signal or failed cleanup makes the process exit with an
  error.

## How to run or test it

With the [test services](../../test/README.md) available, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials/personal-key-routes.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/logging.test.ts apps/server/test/process/shutdown.test.ts
```
