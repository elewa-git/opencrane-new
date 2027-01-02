# Allowed web domains

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Web destinations for assistants](../README.md) › Allowed web domains

**Choosing where assistants may browse**

Admin views the current list → **Edited sites are checked and saved** → Isolation reads the new policy

Admins need to see which sites assistants may visit and change them without undoing a
colleague's work. This code reads the list and saves an edit against the version the admin
saw.

## What it is responsible for

Check current admin access and save a change only against the list the admin saw.

## Main files

- [allowed-websites.ts](allowed-websites.ts) checks a request and reads or saves the list.
- [destinations.types.ts](destinations.types.ts) describes the installation and its services.

## How it connects

[Admin](../../../admin/permissions/src/egress/README.md) handles browser requests.
[Isolation](../../../isolation/network/egress/src/egress-domains.ts) reads the saved policy.
[Admin API tests](../../../../apps/admin-api/test/README.md) require a second
check through Gateway for `setApprovedDomains`. The installed hosts use `setDomains`.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
