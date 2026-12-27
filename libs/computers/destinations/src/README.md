# Allowed web domains

An admin can see and change the list of sites assistants may visit.

## What it is responsible for

Check current admin access and save a change only against the list the admin saw.

## Main files

- [index.ts](index.ts) checks a request and reads or saves the list.
- [destinations.types.ts](destinations.types.ts) describes the installation and its services.

## How it connects

[Admin](../../../admin/permissions/src/egress/README.md) handles browser requests.
[Isolation](../../../isolation/network/egress/src/egress-domains.ts) reads the saved policy.
[Admin API tests](../../../../apps/admin-api/test/README.md) require a second
check through Gateway for `setApprovedDomains`. The installed hosts use `setDomains`.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
