# Website permission connections

Exercise the two private connections needed for an administrator to change
the websites that assistants may visit.

## What it is responsible for

Send a reference to one change over a fresh, mutually authenticated TLS
connection. Require the exact public certificate of the expected peer as
well as the correct issuing authority and host. Stop waiting as soon as
the caller cancels. No browser cookie or list of websites crosses either
connection.

## Main files

- [The transport](src/transport.ts) sends a single request and checks the matching
  answer. It also supplies the handler used by both listeners.
- [The identity](src/transport.types.ts) holds one role's private credentials and
  the other role's public certificate.

## How it connects

The [fixture](../../../infra/dev-stack/test/website-permission.ts) opens two
private HTTPS listeners on loopback. Admin API sends a reference to Gateway.
Gateway asks Approver on the second connection. They use separate test
authorities and role certificates. No installed service trusts these identities.

Each listener accepts only a JSON POST to `/permissions/websites`. Both sides
check the [permission contract](../../../libs/protocol/computers/destinations/README.robot.md).
An incomplete or unrelated answer cannot confirm a change.

## How to run or test it

Use the [Admin API tests](../../../apps/admin-api/test/README.md) from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/admin-api/test
```
