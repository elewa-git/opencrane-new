# Server entry points and requests

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Server](../README.md) › Server entry points and requests

**Using OpenCrane from the browser**

Open the website → **Check and route the request** → See the result

When someone sends a message or changes a setting on the website, the request needs to reach
the right place. The server receives it, checks access and passes it on to be handled. A
separate private process handles permission, spending and outside connections for AI model
calls.

## What it is responsible for

The server starts the HTTP and WebSocket listeners and connects each request
to its access checks and storage. A separate process handles gateway decisions
and reported usage. The request handlers stay grouped by the work people do.

## Main files

- [Runtime settings](runtime/README.md) separate account operations, protect request details
  and close connections.
- [Telemetry](telemetry/README.md) starts optional tracing and flushes it on shutdown.
- [main.ts](main.ts) starts the service and [server.ts](server.ts) registers HTTP routes.
- [Private Memory checks](qualification/README.md) run a supervised check inside
  the selected container before Isolation accepts the saved installation result.
- [service-protection.ts](service-protection.ts) opens a local socket so the collector
  can check the process that delivers private data.
- [Browser WebSockets](realtime/README.md) check sessions and send live updates.
- [models-main.ts](models-main.ts) runs the private services while
  [Budget](../../budget/src/main.ts) holds the writer lease and
  checks usage before expiring reservations. When asked to stop, it waits for
  the gateway's last report and checks the writer still holds the lease before
  saving it. The reader gets the event log and two reporting operations. The
  [private launcher](../../../infra/dev-stack/private-services.ts) supplies
  [Approver](../../approver/src/main.ts), which accepts permission requests.
  The [gateway listener](../../agent-gateway/src/README.md) opens one private port per permitted
  connection to an outside site.
- [Launch settings](models/launch/README.md) separate personal sign-in, payment by the
  organisation and the private Memory destination.
- [Routines](routines/README.md) exposes read routes and checks changes to saved work.

| If the request concerns… | Follow these handlers |
| --- | --- |
| Joining or returning | [Sign-in](auth/README.md), [membership](members/README.md), [onboarding](onboarding/README.md) |
| A conversation | [Assistants](assistants/README.md), [chat](chat/README.md), [memory](memory/README.md) |
| The working environment | [Computers](computers/README.md), [files](files/README.md), [network access](../../../libs/admin/permissions/src/egress/README.md) |
| Tools and model calls | [Integrations](integrations/README.md), [providers](providers/README.md), [models](models/README.md), [call reviews](effects/README.md) |
| Organisation activity | [Overview](overview/README.md), [change history](audit/README.md) |

## How it connects

The website shows members the results, while operations workers carry out the background
work.

The [website](../../web/README.md) presents the result to the member.
[Operations workers](../../ops/README.md) carry out background work. See the
[server guide](../README.md) for startup settings and the
[server tests](../test/README.md) for example requests.

### Business logic

- Memory setup is accepted only after a supervised check inside the selected computer.
- Usage is checked before an expired spending reservation is released.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/server
```
