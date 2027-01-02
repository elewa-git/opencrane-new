# Connection Credential Staging

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Connection Secrets](../README.md) › Connection Credential Staging

**Locking connection staging and returning verified storage identities**

Connection change starts → **Hold lock and stage material** → Record event or clean up

Unlocked staging or recovery runs can collide on the same connection, and a failed unlock could
obscure why a change was refused. Holding one database lock across those steps and returning
only a confirmed storage identity preserves refusals and keeps storage errors out of command
replies.

## Where it fits

OAuth consent, renewal and reconciliation workflows join Models bearer connection and
credential broker modules in calling the stage lock, while bearer connection saving also calls
material staging. They receive either the locked operation outcome or a verified storage
identity for the saved credential.

### Business logic

- One database lock spans staging, append recovery and cleanup, keeping the original refusal if
  releasing the lock also fails.
- Material staging hands back only a confirmed storage identity to the saving command and keeps
  storage errors out of the response.

[Connection Staging Helpers](src/README.md) · [Technical guide](README.robot.md)
