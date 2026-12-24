# Read-only view records

Distinguish a failed attempt from the end of a session.

## What it is responsible for

Check the saved fields of each desktop view and name the allowed reasons.

## Main files

- [Views](views.ts) checks sessions, stops and refusals.
- [View reason types](views.types.ts) give Server the allowed choices.

## How it connects

The [registry](../../../main/src/bridge-events.ts) uses the same records as
[Server](../../../../../apps/server/src/computers/view.ts). Identifiers come
from [Fields](../../../fields/README.md).

## How to run or test it

Run the [viewing checks](../README.md#how-to-run-or-test-it) at the repository root.
