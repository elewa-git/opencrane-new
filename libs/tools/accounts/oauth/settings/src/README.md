# Settings loading and edit tracking

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Settings and Callback Path](../README.md) › Settings loading and edit tracking

Start with the settings file loader to see how operator configuration is read on each check,
then review the callback path and event-logged change markers.

## Main files

- [callback-path.ts](callback-path.ts) — Supply the shared callback path for personal OAuth
  sign-in
- [oauth-configuration-change.ts](oauth-configuration-change.ts) — Record start markers and
  completion digests for trusted OAuth setting edits in the event log
- [oauth-configuration-file.ts](oauth-configuration-file.ts) — Read and validate one server's
  current operator OAuth settings from a file on each check

[Verification](../README.robot.md#verification)
