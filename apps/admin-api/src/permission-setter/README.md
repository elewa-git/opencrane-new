# Permission setter

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Admin API](../../README.md) › [Admin API entry points](../README.md) › Permission setter

**Managing an organisation's permissions**

Start the permission service → **Receive a permission request** → Check the request and its sender

An administrator may want to see which tools an assistant can use, or change the websites it
may visit. The permission service receives that request and directs it to the right checks.
Requests to approve something while an assistant is running are handled elsewhere, so they
stay separate from these settings.

## What it is responsible for

Check the organisation and silo before binding a socket on one IP address. Reject changes while
the installation is read-only. Keep runtime approval requests off this listener.

## Main files

- [listener.ts](listener.ts) registers the routes and owns the socket.
  The checked listener requires a Gateway permission operation for website writes.
  Only tests start that listener.
- [website-client.ts](website-client.ts) checks the Gateway identity before
  opening a checked listener. Only the test installation supplies these settings.
- [listener.types.ts](listener.types.ts) specifies what the caller supplies and closes.

## How it connects

The Admin API process opens this listener, and Permissions connects each operation to its
request checks.

[Permissions](../../../../libs/admin/permissions/README.md) connects each operation
to the [request checks](../../../../libs/admin/requests/README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Is this a change during read-only mode?"} -->|Yes| yesPath["Reject the change"]
  decision -->|No| noPath["Continue to request checks"]
```

- The organisation and silo must pass their checks before the listener opens on one IP
  address.
- Changes are rejected while the installation is read-only.
- The checked listener requires a Gateway permission operation for website changes, and only
  tests currently start it.

## How to run or test it

Run `nice -n 10 npm run typecheck -w apps/admin-api` at the repository root.
