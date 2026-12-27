# Desktop view records

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Desktop viewing events](../README.md) › Desktop view records

**Watching an assistant's desktop**

Decide on the view → **Check its saved fields** → Replay the viewing history

Someone reading the history should be able to tell when a member watched a desktop and when
they took control of its input. These definitions cover the watching side. They check the
fields of each saved view and name the reasons it may be refused or stopped.

## What it is responsible for

Check the saved fields of each desktop view and name the allowed reasons.

## Main files

- [Views](views.ts) checks sessions, stops and refusals.
- [View reason types](views.types.ts) give Server the allowed choices.

## How it connects

The [registry](../../../main/src/bridge-events.ts) uses the same records as
[Server](../../../../../apps/server/src/computers/view.ts). Identifiers come
from [Fields](../../../fields/README.md).

### Business logic

- A stop belongs to a session that was admitted, while a refusal describes an attempt that
  never became one.
- Each refusal or stop must use one of the allowed reasons.

## How to run or test it

Run the [viewing checks](../README.md#how-to-run-or-test-it) at the repository root.
