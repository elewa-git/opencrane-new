# Personal key save contract

## Request

Import [savePersonalKey](src/personal-key-save.ts) from
`@opencrane/tools-credentials-personal/save`. Import
[PersonalKeyDependencies and PersonalKeySaveInput](src/personal-key-save.types.ts)
from `@opencrane/tools-credentials-personal/save.types`.
[Server](../../../../apps/server/src/integrations/personal/personal-key-routes.ts) supplies the
authenticated member separately from the command. The
[request schema](../../../protocol/tools/personal/src/personal-connections.ts) limits the
key to 1–4,096 printable ASCII characters without spaces. Pass the key as
`material` and the profile revision, generation, server and deadline in `command`.

## Verification and custody

The [connection writer](../../../models/main/src/bearer-connections.ts) holds the profile
lock and checks the expected revision and membership. Before the
[identity check](../registration/src/identity.ts), require a current
grant to the registered server. Supply the [private client](../verification/README.robot.md)
as `verify`. Send the saved registration sequence and candidate to Gateway together.
Only Gateway knows how to reach the reviewed identity tool.
Refuse an invalid subject or a credential echo before calling `custody.stage`.
When the reference is ready, recheck authority before appending the event.
A concurrent revocation prevents the new key from becoming active.

## Failure reporting

Map the [safe refusal](../registration/README.robot.md#safe-refusal) to
`identity_invalid`. A tool that rejects the candidate uses the distinct
`identity_unverified` label.

[Diagnostic labels](src/diagnostic.ts) translate at most eight causes to fixed
values. Stop at a cycle. Gateway records remote verification failures locally.
Server sees a failed check and handles errors from its own TLS and custody calls.

## Verification tests

[Save tests](../../../../apps/server/test/connections/credentials/personal-key-turn.test.ts)
cover ownership, rejected keys and revocation during staging or append.
[Dispatch tests](../../../../apps/server/test/conversations/turns/tools/personal-key-dispatch.test.ts)
check that replaying an approved call cannot read the key twice.
