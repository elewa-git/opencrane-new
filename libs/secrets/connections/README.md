# Connection Secrets

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Connection Secrets

**Saving, renewing and cleaning up connection credentials**

Connection change starts → **Coordinate secret staging** → Record or clear connection

Concurrent updates to a connection can clash during staging or leak low-level storage failures
into command results. Grouping lock coordination and identity handoff gives callers a single
place to keep connection credential changes orderly.

## Where it fits

Bearer connection modules in Models alongside account OAuth and maintenance workflows call into
this area during saves, refreshes and reconciliation. They receive a locked execution boundary
or a confirmed storage identity so connection changes can proceed.

## Packages

- [Connection Credential Staging](staging/README.md)
