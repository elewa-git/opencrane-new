# Secrets contracts

## Public modules

Server and Ops load private settings with `connectionCustodyFromFile` from
[`@opencrane/secrets/connection-custody-file`](src/custody/connection-custody-file.ts).
Use `@opencrane/secrets/connection-custody` to work with the configured store.
Import the types for pending changes from `@opencrane/secrets/connection-custody-stage`.
[Tools](../../tools/accounts/README.robot.md#saving-a-personal-key) checks access when
a member saves a key. Models checks access and chooses a credential for a call.
The storage library neither
authorises the caller nor writes business events. The database dependency
supplies the lock type used by `withConnectionStage` in
`@opencrane/secrets/connection-stage-lock`.

Import [credential checks](src/custody/credential-patterns.ts) directly from
`@opencrane/secrets/credential-patterns`. These helpers check whether text contains
a credential or a fragment of one. They can run without loading a key store.

## Personal ChatGPT grants

`@opencrane/secrets/chatgpt-schema` exports `CredentialClient`, `Credential`, `credential` and
`required`. The strict credential schema requires a consent ID. The stored form
accepts older grants without one. Models uses the same scopes at sign-in and
renewal. Read the [schema](src/custody/chatgpt/schema.ts) for the exact fields.
Import `credentialStore` from `@opencrane/secrets/chatgpt`. The
[store](src/custody/chatgpt/credentials.ts) uses only the directory and client ID. Models validates the complete registration
and passes the encryption key separately.

Only a missing file means the member is unlinked. The store checks issuer,
client ID and owner on read. Older records use the encrypted file digest until
renewal saves a consent ID. Keep the confirmed grant check and replacement
in the same per-owner queue. Link, renewal, removal and the start of a send
must share the same store instance.

## Personal conversation keys

`@opencrane/secrets/personal` exports `personalKeyHandler`. Ops registers
`prepare-personal-key` when `PERSONAL_KEY_DIRECTORY` is set. The
[worker settings](../../../apps/ops/README.robot.md) describe when to enable
or backfill this job. The packaged installation leaves it off.

Validate the event and member subject. Ask People for the current role with
a ten-second deadline. Skip a member who has left. A current member can have
a key without a personal assistant. Call `conversationKeys.provision` for
the event's silo and `personal:<memberId>`. Repeated delivery must leave
the first key in place. This worker appends no events.

## Private files

Import `providerSecrets` from `@opencrane/secrets/provider-secrets`.
`providerSecrets(directory)` accepts a reference of the form
`secret:provider-` followed by 64 lower-case hexadecimal characters. Create
the directory with mode `0700` and temporary files with mode `0600`.
Link the completed file to its final name. If the destination already exists,
preserve it without comparing the stored key. The caller supplies a directory
on a filesystem that supports hard links.

## Connection credentials

`connectionCustodyFromFile` returns `undefined` when the file is missing.
Invalid configuration raises `Connection custody configuration unavailable`.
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

Run `nice -n 10 npx vitest run libs/secrets/main/test` for local file publication.
The [connection tests](../../models/main/test/connection-custody.test.ts) and
[lock tests](../../models/main/test/connection-stage-lock.test.ts) also exercise Models
and use disposable services. See the [Models guide](../../models/main/README.robot.md)
for their setup.
