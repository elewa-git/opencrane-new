# Secrets contracts

## Public modules

[Account setup](../../tools/account-setup/README.robot.md), Agent Gateway and Ops
load private settings with `connectionCustodyFromFile` from
[`@opencrane/secrets/connection-custody-file`](src/custody/connection-custody-file.ts).
Server receives only the operations for staging a key, completing sign-in and
starting renewal. It cannot import the store constructor. The application still
runs account setup in the Server process with the same private mount.
Import the types for pending changes from `@opencrane/secrets-stages/types`.
[Stage checks](../stages/README.robot.md) also own object names and credential verification.
[Tools](../../tools/accounts/README.robot.md#saving-a-personal-key) checks access when
a member saves a key. Models checks access and chooses a credential for a call.
The storage library neither
authorises the caller nor writes business events.
[Connection staging](../connections/staging/README.md) owns `withConnectionStage` in
`@opencrane/secrets-connections-staging/lock`. The database dependency supplies its lock type.

Import [credential checks](../redaction/src/credential-patterns.ts) directly from
`@opencrane/secrets-redaction`. These helpers check whether text contains
a credential or a fragment of one. They can run without loading a key store.

## Reading a private reply

Pass a validator to [readResponse](../replies/src/connection-custody-response.ts) from
[Private replies](../replies/README.md).
The reader counts bytes before decoding JSON. A missing body, invalid JSON or
a reply over the limit fails before the validator runs. The caller chooses
whether an unexpected shape raises an error or returns an unsuccessful check.

A single Kubernetes Secret and a ChatGPT usage error have a limit of 32,768 bytes.
The Secret list allows 1,048,576 bytes for up to 25 entries. A malformed entry
does not prevent recovery of other entries on the same page. Sign-in and token
renewal allow 65,536 bytes per reply. The
[reader tests](../replies/test/connection-custody-response.test.ts) check the exact byte
limit with multibyte text and confirm that callers see only validated fields.

## Personal ChatGPT grants

`@opencrane/secrets-chatgpt/schema` exports `CredentialClient`, `Credential`, `credential` and
`required`. The strict credential schema requires a consent ID. The stored form
accepts older grants without one. Models uses the same scopes at sign-in and
renewal. Read the [schema](../chatgpt/src/schema.ts) for the exact fields.
Import `credentialStore` from `@opencrane/secrets-chatgpt`. The
[store](../chatgpt/src/credentials.ts) uses only the directory and client ID. Models validates the complete registration
and passes the encryption key separately.

Only a missing file means the member is unlinked. The store checks issuer,
client ID and owner on read. Older records use the encrypted file digest until
renewal saves a consent ID. Keep the confirmed grant check and replacement
in the same per-owner queue. Link, renewal, removal and the start of a send
must share the same store instance.

## Private files

The grant store and connection journal use [private files](../files/README.robot.md).
Their callers choose separate directories and keep the references out of public replies.

## Connection credentials

`connectionCustodyFromFile` returns `undefined` when the file is missing.
Only `ENOENT` leaves the optional store disabled. An unreadable file, malformed
JSON, extra fields or a rejected keyring raise `Connection custody configuration unavailable`.
Only the failed step appears as the cause. It distinguishes reading the file,
decoding JSON and checking the settings. Keep the original path, validation
details and file contents out of the startup error.
The private JSON file supplies `apiUrl`, `namespace`, `journalDirectory`,
`currentKeyId` and `keys`. Use a loopback HTTP proxy. Keep earlier key ids
while their credential generations exist. Each key is a base64 value that
decodes to 32–128 bytes.

[connection-custody.ts](src/custody/connection-custody.ts) stages immutable
Kubernetes Secrets. The name identifies the connection and generation.
A keyed check binds the private material to the operation and its deadline.
The [original licence notice](src/custody/connection-custody.NOTICE) accompanies
the checks adapted from OC1 commit `10abd0ef6` in
`kubernetes-mcp-connection-secret-store.ts` and `mcp-connection-material-verifier.ts`.

## Recovery and deletion

The [private journal](src/custody/connection-stage-journal.ts) flushes each
record and its directory. It stores the operation id, reference, expected
sequence, deadline and first UID and resource version. It contains no credential
or verifier. It cannot activate a connection.

Only the first worker that records a create claim sends the request. After a
lost reply, recovery needs the original UID and version from the journal or
from independent evidence of the create reply. Matching content alone cannot
establish that identity. A retry never sends another create.

Record the identity before deletion and send both UID and version as preconditions.
Only a later GET returning 404 confirms deletion. If a finaliser keeps the object
readable, the result remains `unknown`. After a restart, check for absence first.
Retry deletion only when the original identity and bindings still match.
The caller must separately rule out late activation before cleaning up a stage.

## Checks

Run `nice -n 10 npx vitest run libs/secrets/main/test` for the private settings checks.
The [connection tests](../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) and
[lock tests](../../../tests/integration/models/accounts/test/connection-stage-lock.test.ts) also exercise Models
and use disposable services. See the [Models guide](../../models/main/README.robot.md)
for their setup.
