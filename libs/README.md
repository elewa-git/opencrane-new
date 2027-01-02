# Shared libraries

[OpenCrane](../README.md) › Libraries

**Finding the code behind a shared rule**

Open the guide for the subject → **Find the package that owns the operation** → Import directly from that package

The browser, server and background workers need to agree on matters such as who a person is
and what they may see. This folder groups shared code by subject, such as files, people or
budgets. If you are new here, start with the subject you want to change, and its guide will
point you to the right package.

## What it is responsible for

Open a domain guide for its package map. Import directly from the package
that owns an operation. Only domain-wide code needs a `main` package. See [the Agents example](agents/README.md).

Keep each decision in the library that owns its rules. Start with the message contract when a
response changes, then follow the caller to the library that decides which values it may return.

## Main files

- [admin](admin/README.md) checks browser requests to manage grants and web destinations.
- [agents](agents/README.md) defines who an assistant belongs to and how it is set up.
- [auth](auth/README.md) checks identities and issues short-lived credentials.
- [authz](authz/README.md) checks relationships and permissions through OpenFGA.
- [computers](computers/README.md) manages assistant computers and handles desktop views and screenshots.
- [conversations](conversations/README.md) saves messages and chooses earlier exchanges for a turn.
- [events](events/README.md) defines the records of saved changes.
- [event-store](event-store/README.md) writes those records to NATS JetStream and reads them back in order.
- [files](files/README.md) checks uploads and connects to file storage.
- [projections](projections/README.md) turns saved records into tables that readers can query.
- [handlers](handlers/README.md) queues background work and retries interrupted jobs.
- [isolation](isolation/README.md) protects processes, checks destinations, manages computers and stops tool servers.
- [memory](memory/README.md) checks whose facts a person can read and change.
- [models](models/README.md) selects an AI service and checks when a call may run.
- [budgets](budgets/README.md) rebuilds spending limits and holds from the silo's saved events.
- [people](people/README.md) matches accounts to members and checks membership changes.
- [routines](routines/README.md) checks a saved run and its owner's approval for a company tool call.
- [secrets](secrets/README.md) stores provider keys and credentials for connected accounts.
- [tools](tools/README.md) discovers remote tools and prepares accounts and gateway settings.
- [protocol](protocol/README.md) defines messages the browser and server exchange.
- [observability](observability/README.md) provides shared logging and tracing.

## How it connects

The [applications](../apps/README.md) start the processes and choose their dependencies. Import a
library through the entry points declared by its package. Keep application startup and HTTP route
registration with the application.

See the [OpenCrane guide](../README.md) for the wider context.

### Business logic

- The aim is to keep each decision in the library that owns its rules, but code is still
  being moved and some rules may not have a single owner yet.
- A change to a response starts with the message contract, then moves to the library that
  decides which values it may return.
- Application startup and web route registration stay with the application.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run lint:deps
```
