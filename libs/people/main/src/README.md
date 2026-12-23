# People source

This folder exposes the membership operations used by the server.

## What it is responsible for

Keep membership decisions together while the server chooses the account
and handles the HTTP request.

## Main files

- [Effective access](effective-access/README.md) checks roles and permissions.
- [index.ts](index.ts) lists the public operations, types and shared errors.
- [Membership](membership/README.md) handles invitations, access reviews, roles and departures.

## How it connects

Callers import from `@opencrane/people`. The [package guide](../README.md)
shows the libraries that supply events, read tables and permission receipts.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
