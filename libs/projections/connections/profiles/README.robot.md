# Personal profile index contract

## Worker and input

Import `connectionProfiles` from `@opencrane/projections-connections-profiles`.
The [catalogue worker](../../../../apps/ops/src/projector/startup.ts) and
[package restore](../../../../infra/package/pilot-projections.ts) use the same
projection. Its name and independent checkpoint stay `connection-profiles`.
The projection and account list both import `connectionProfileCheckpoint`
from [the checkpoint definition](src/checkpoint.ts). The list imports only
this name and leaves table updates to the worker.
[Main](../../main/README.md) supplies the projection and query interfaces.

The [account validator](../../../events/connections/main/src/accounts.ts)
accepts `connection.created` only with a personal activation and a subject
matching the user, server and profile. An unrelated event, an older record
without activation or a mismatched subject produces no insert.

## Table and reads

`connection_profiles` stores `silo`, `member_id`, `server_id`, `profile_id`
and `position`. The first four columns form the primary key. A conflict
keeps the original position. The `connection_profiles_page` index orders
the selected member and server within the silo by that position.
The table contains no credential, reference to a secret or account status.

[Tools](../../../tools/accounts/README.robot.md#personal-profiles) checks
that the projection has caught up. A page cursor includes the rebuild
generation. The account history supplies the current status of each profile.
The [Server tests](../../../../apps/server/test/connections/profiles/connection-profile-list.test.ts)
exercise paging, current membership and replay on disposable services.
