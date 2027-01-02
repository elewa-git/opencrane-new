# Backup and recovery tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Event store integration suites](../README.md) › Backup and recovery tests

**Verifying event backup, restore, and home volume export scripts**

Seed local NATS broker fixture → **Run backup, export, and restore tests** → Verify clean recovery and refusals

Operators and engineers maintaining disaster recovery tooling use this suite to confirm that
event archives and encrypted home volumes restore cleanly. Defects in backup or restore scripts
could publish partial archives, damage an existing stream, or prevent recovery after data loss.

## Where it fits

Maintainers invoke this package locally via Vitest using temporary NATS brokers and local
filesystem paths, outside any running product service. Returned test results show whether
backup, inventory, export, and restore scripts honour safety checks.

### Business logic

```mermaid
flowchart TD
  decision{"Does the snapshot end with a clean status?"} -->|Yes| accepted["Publish the completed event backup"]
  decision -->|No| other["Refuse and remove partial backup files"]
```

- Backups publish only after a clean final snapshot status and remove partial files on refusal.
- Restores reject invalid targets before sending bytes without erasing or retrying the target
  stream, and restored streams retain command history after client restart.
- Volume exports complete with zero homes only for an empty event-derived inventory, withhold
  the whole set on error, and close readers without leaking private diagnostics.

[Recovery integration suites](test/README.md) · [Technical guide](README.robot.md)
