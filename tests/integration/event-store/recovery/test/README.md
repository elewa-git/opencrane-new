# Recovery integration suites

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Event store integration suites](../../README.md) › [Backup and recovery tests](../README.md) › Recovery integration suites

Protects against corrupt backups, unsafe stream overwrites during restore, leaked private
diagnostics, and unrecoverable home volumes.

## Main files

- [backup.test.ts](backup.test.ts) — Confirms command history recognition after restoring a
  native JetStream snapshot on a fresh server
- [computer-volume-export.test.ts](computer-volume-export.test.ts) — Verifies encrypted home
  volume exports, metadata authentication, byte-exact recovery, and failure withholding
- [computer-volume-inventory.test.ts](computer-volume-inventory.test.ts) — Checks event-derived
  home volume inventories, retained home deduplication, and private output suppression
- [event-backup.test.ts](event-backup.test.ts) — Tests native event backup export, clean final
  status checks, partial file removal, and executable permissions
- [event-restore.test.ts](event-restore.test.ts) — Verifies absent-stream restoration,
  post-restart command history recognition, non-destructive refusal, and executable permissions

[Verification](../README.robot.md#verification)
