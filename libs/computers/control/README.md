# Desktop control

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Desktop control

**Taking over an assistant's desktop**

Member asks to take control → **Supervisor confirms the desktop is idle** → Permitted session may send input

Sometimes a member needs to step in and use an assistant's desktop directly. Two people or
programs typing at once would cause confusion, so the assistant must stop first. Temporary
control is designed to manage that handover and remains switched off in normal use.

## What it is responsible for

Keep the checks that stop work separate from the checks that allow someone to watch
or send input. A stopped executor alone cannot prove the desktop is idle.

## Main files

[Control](main/README.md) checks who may request control.
[Leases](leases/README.md) limits which session may send input. [Pausing](pausing/README.md) checks the supervisor’s replies and saves the
outcome against the current control request.

## How it connects

[Server](../../../apps/server/src/chat/bridge/README.md) owns the signed connection
to the Computer. [Viewing](../viewing/README.md) checks whether the member may
watch the desktop. [Lifecycle](../lifecycle/README.md)
handles idle computers between conversations.

### Business logic

```mermaid
flowchart TD
  decision{"Is the desktop confirmed idle?"} -->|Yes| yesPath["Check who may send input"]
  decision -->|No| noPath["Keep input blocked"]
```

## How to run or test it

Run the [Server control tests](../../../apps/server/test/computers/control/README.md).
The [package guide](pausing/README.md#how-to-run-or-test-it) covers receipt and deadline tests.
