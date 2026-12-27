# Host schedules

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [Development stack](../README.md) › Host schedules

**Checking OpenCrane every day**

Reach the scheduled time → **Start the daily launcher** → Test a fresh copy

A fresh installation can break even when a developer's existing copy still works. These
schedules tell the developer machine when to test a new copy of OpenCrane each day. A second
timer looks for approved virus scanner updates for an installed package.

## What it is responsible for

- Schedules one check each day at 03:17 UTC.
- Runs the check as a user service with low scheduling priority.
- Starts the installed launcher from its own working folder.
- Leaves missed runs skipped when the timer was not running at the scheduled time.
- Checks for a new approved scanner at midnight and noon UTC for each enabled slot.

## Main files

| File | What it does |
| --- | --- |
| `opencrane-daily-fresh.timer` | Sets the daily time and names the service to start. |
| `opencrane-daily-fresh.service` | Sets the launch command and the folder it runs from. |
| `opencrane-scanner-refresh@.timer` | Sets the scanner refresh times for a slot. |
| `opencrane-scanner-refresh@.service` | Runs the refresh from the worktree that owns the slot. |

## How it connects

The machine's service manager reads these schedules and starts the daily launcher or the
scanner refresh.

The [development stack](../README.md) includes an
[installer](../install-daily-fresh-timer.sh) that copies these files into the user's
systemd settings. systemd is the Linux service manager. The
[launcher](../daily-fresh-run.sh) updates a separate checkout before the
[daily check](../daily-fresh.sh) claims a spare stack and tests the product.
The [scanner installer](../install-scanner-refresh-timer.sh) enables the refresh
timer for the running package.

```mermaid
flowchart LR
  stack["Development stack"] --> schedule["systemd<br/>daily schedule"]
  stack --> launcher["Daily launcher"]
  schedule --> launcher
  schedule --> refresh["Scanner refresh"]
```

### Business logic

- The daily check starts at 03:17 UTC with low priority. A run missed while the timer was
  off stays skipped.
- Each enabled package looks for a newly approved scanner at midnight and noon UTC.

### Scope

These files do not contain the browser tests or decide which spare stack is free.

## How to run or test it

On a Linux host with systemd, check both schedules and the services they target before
installation. Run this from the repository root.

```sh
systemd-analyze --user verify infra/dev-stack/systemd/opencrane-*.{timer,service}
```
