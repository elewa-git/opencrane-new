# Permission setter

Follow a request to view or change an organisation's permissions.

## What it is responsible for

Check the organisation and silo before binding a socket on one IP address. Reject changes while
the installation is read-only. Keep runtime approval requests off this listener.

## Main files

- [listener.ts](listener.ts) registers the routes and owns the socket.
  The checked listener requires a Gateway permission operation for website writes.
  Only tests start that listener.
- [listener.types.ts](listener.types.ts) specifies what the caller supplies and closes.

## How it connects

[Permissions](../../../../libs/admin/permissions/README.md) connects each operation
to the [request checks](../../../../libs/admin/requests/README.md).

## How to run or test it

Run `nice -n 10 npm run typecheck -w apps/admin-api` at the repository root.
