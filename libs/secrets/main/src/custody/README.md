# Credential storage

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Secrets](../../../README.md) › [Main](../../README.md) › [Private credential operations](../README.md) › Credential storage

**Connecting a personal account**

Record the pending change → **Save and verify the copy** → Clean up the old version

A save or removal can succeed even when its reply is lost. This code checks which private
copy belongs to the request before acting on it, so recovery continues with the right one.

## What it is responsible for

Store one version of a connection credential.
After a lost reply, check the identity of the saved copy before acting on it.
Two copies with the same contents can belong to different requests.

## Main files

- [connection-custody-file.ts](connection-custody-file.ts) checks the private settings
  before opening the store. Only an absent mount leaves the store disabled.
- [connection-custody.ts](connection-custody.ts) creates and checks Kubernetes Secrets.
- [Storage contracts](connection-custody.types.ts) describe a verified object and its keyring.
- [connection-stage-journal.ts](connection-stage-journal.ts) records the object identity for recovery.

## How it connects

Provider routes save provider keys, while connection commands save references to members'
connection credentials. Cleanup later requests removal of the expected version only.

The [provider route](../../../../../apps/server/src/providers/routes.ts) writes keys.
[Connection commands](../../../../tools/credentials/bearer/src/bearer-connections.ts) save references.
[Cleanup](../../../../tools/accounts/maintenance/src/connection-cleanup.ts) requests removal only for the
expected version. A second read through the Kubernetes proxy confirms absence.
The [licence notice](connection-custody.NOTICE) covers the Kubernetes checks.

[Object identity](../../../stages/src/connection-custody-identity.ts) gives retries the same storage name.
[Private files](../../../files/README.md) publishes grants and journal entries once.
[ChatGPT account storage](../../../chatgpt/README.md) keeps each member’s encrypted grant.
[Connection staging](../../../connections/staging/README.md) holds the preparation materials and
profile lock for saved connections. [Private replies](../../../replies/README.md) check the byte limit
before the caller validates the fields it needs. [Private text checks](../../../redaction/README.md)
look for credentials copied into replies.

### Business logic

```mermaid
flowchart TD
  decision{"Saved identity matches?"} -->|Yes| yesPath["Continue with this copy"]
  decision -->|No| noPath["Leave this copy alone"]
```

- Matching contents are insufficient proof, because two identical copies can belong to
  different requests.
- Work on one profile is coordinated through a PostgreSQL lock.
- Removal is confirmed only when a second read finds the copy absent.
- The store stays disabled when its private settings are absent, but damaged settings are
  refused.

## How to run or test it

Start [the Models test services](../../../../models/main/README.robot.md#run-and-test).
From the repository root, run
`nice -n 10 npx vitest run tests/integration/models/credential-custody/test/connection-custody.test.ts`.
