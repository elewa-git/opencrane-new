# Personal key save contract

## Request

Import [savePersonalKey](src/personal-key-save.ts) from
`@opencrane/tools-credentials-personal/save`. Import
[PersonalKeyDependencies and PersonalKeySaveInput](src/personal-key-save.types.ts)
from `@opencrane/tools-credentials-personal/save.types`.
[Server](../../../../apps/server/src/integrations/personal-key-routes.ts) supplies the
authenticated member separately from the command. The
[request schema](../../../protocol/main/src/personal-connections.ts) limits the
key to 1–4,096 printable ASCII characters without spaces. Pass the key as
`material` and the profile revision, generation, server and deadline in `command`.

## Verification and custody

The [connection writer](../../../models/main/src/bearer-connections.ts) holds the profile
lock and checks the expected revision and membership. Before the
[identity check](../../../models/main/src/bearer-identity.ts), require a current
grant to the registered server. Tests may supply a private network fixture.
Refuse an invalid subject or a credential echo before calling `custody.stage`.
When the reference is ready, recheck authority before appending the event.
A concurrent revocation prevents the new key from becoming active.

## Verification tests

[Save tests](../../../../apps/server/test/connections/credentials/personal-key-turn.test.ts)
cover ownership, rejected keys and revocation during staging or append.
[Dispatch tests](../../../../apps/server/test/conversations/turns/tools/personal-key-dispatch.test.ts)
check that replaying an approved call cannot read the key twice.
