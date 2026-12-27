# Profile and list readers

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [Saved tool account profiles](../../README.md) › [Profile reviews and account lists](../README.md) › Profile and list readers

Start with the administrator profile reader because it shows how access is checked before saved
details are returned.

## Main files

- [admin-profile.ts](admin-profile.ts) — Return one member's saved profile to a current
  administrator
- [connection-admin-disable-change-read.ts](connection-admin-disable-change-read.ts) — Confirm
  an earlier administrator block and read the profile's current state
- [connection-profile-admin-read.ts](connection-profile-admin-read.ts) — Load and validate
  saved profile history for checks within this package
- [profile-list.ts](profile-list.ts) — Build a member's paged account list and find servers
  with saved profiles

[Verification](../README.robot.md#verification)
