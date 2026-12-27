# Credential storage

Keep the right private copy when a save or removal is interrupted.

## What it is responsible for

Store an encrypted grant or one version of a connection credential.
After a lost reply, check the identity of the saved copy before acting on it.
Two copies with the same contents can belong to different requests.

## Main files

- [Personal ChatGPT grants](chatgpt/README.md) stores each member’s encrypted grant.
- [Private files](../../../files/README.md) publishes grants and journal entries once.
- [connection-custody-file.ts](connection-custody-file.ts) checks the private settings
  before opening the store. Only an absent mount leaves the store disabled.
- [Private replies](connection-custody-response.ts) check the byte limit before the caller
  validates the fields it needs.
- [connection-custody.ts](connection-custody.ts) creates and checks Kubernetes Secrets.
- [Storage contracts](connection-custody.types.ts) describe a verified object and its keyring.
- [Object identity](../../../stages/src/connection-custody-identity.ts) gives retries the same storage name.
- [connection-stage-journal.ts](connection-stage-journal.ts) records the object identity for recovery.
- [connection-stage-lock.ts](connection-stage-lock.ts) coordinates work on a profile through PostgreSQL.
- [credential-patterns.ts](credential-patterns.ts) checks replies for copied private text.

## How it connects

The [provider route](../../../../../apps/server/src/providers/routes.ts) writes keys.
[Connection commands](../../../../models/main/src/bearer-connections.ts) save references.
[Cleanup](../../../../tools/accounts/src/connection-cleanup.ts) requests removal only for the
expected version. A second read through the Kubernetes proxy confirms absence.
The [licence notice](connection-custody.NOTICE) covers the Kubernetes checks.

## How to run or test it

Start [the Models test services](../../../../models/main/README.robot.md#run-and-test).
From the repository root, run
`nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts`.
