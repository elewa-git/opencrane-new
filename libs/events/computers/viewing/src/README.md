# Desktop view and control records

Distinguish watching a desktop from taking control of its input.

## What it is responsible for

Check the saved fields of each desktop view and name the allowed reasons.

## Main files

- [Control](control.ts) checks the request, pause, lease and proof of closure.
- [Stop proof](stop-proof.ts) names the evidence required before control can start.
- [Views](views.ts) checks sessions, stops and refusals.
- [View reason types](views.types.ts) give Server the allowed choices.

## How it connects

The [registry](../../../main/src/bridge-events.ts) uses the same records as
[Server](../../../../../apps/server/src/computers/view.ts). Identifiers come
from [Fields](../../../fields/README.md). The [event builder](../../../definitions/README.md)
pairs each control check with its stream and a saved example.

## How to run or test it

Run the [viewing checks](../README.md#how-to-run-or-test-it) at the repository root.
