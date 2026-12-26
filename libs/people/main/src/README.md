# People source

Find the checks Server, Models and Conversations use to identify members and participants.

## What it is responsible for

Keep membership decisions together while the server chooses the account
and handles the HTTP request.

## Main files

- [Effective access](effective-access/README.md) checks roles, permissions and chat participation.
- [Membership](membership/README.md) handles invitations, access reviews, roles and departures.

## How it connects

Callers import the checks they use from the [named modules](../package.json).
The [package guide](../README.md)
shows the libraries that supply events, read tables and permission receipts.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
