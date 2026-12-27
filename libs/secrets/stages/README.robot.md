# Connection stage contracts

## Ownership

Import the pending operation from `@opencrane/secrets-stages/types`. The
[stage schema](src/connection-custody-stage.ts) checks personal and company
ownership separately. A personal operation carries a user ID. A company
operation identifies a custodian and two revisions. The store also checks the
consent attempt, generation and deadline before acting on a parsed stage.

The [credential broker](../../models/main/src/credential-broker.ts) imports
`CredentialFormat` and `personalStage` from `@opencrane/secrets-stages/values`.
The saved format determines whether storage reads a bearer key or an OAuth
access token. A company credential cannot answer a personal request.

## Object identity

Use `@opencrane/secrets-stages/identity` for the object name, labels and journal
reference. The silo, connection and profile determine the base name. Company
ownership and OAuth attempt IDs distinguish other copies. A regular name also
carries the generation. Keep the existing 40 hexadecimal characters in names
and labels. Changing a name can strand a private copy after a restart.

Use `@opencrane/secrets-stages/digest` inside storage to bind a supplied
credential to its stage. The recorded field order matters. Do not log the
input, the key or the verifier. The [journal](../main/README.robot.md)
must identify the original object and version independently.

## Verification

Run the [connection tests](../../models/main/test/connection-custody.test.ts)
for retries, damaged metadata, version changes and removal. The
[refresh tests](../../tools/accounts/test/renewal/refresh.test.ts) exercise
rotation after an interrupted exchange. Both use disposable services.
