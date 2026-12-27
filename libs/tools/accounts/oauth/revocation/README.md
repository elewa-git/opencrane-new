# Personal OAuth revocation

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › Personal OAuth revocation

**Disconnecting a personal OAuth account locally and retiring its provider credentials**

Member requests profile disconnect → **Record local revoke and retire tokens** → Account disconnected and copies retired

Disconnecting an account must take effect locally right away and clear earlier tokens that
might still work at the provider. Splitting local revocation from private worker cleanup keeps
credentials out of caller replies and prevents newer generations from being deleted by mistake.

## Where it fits

The server profile revocation route calls this package to record a local disconnection and
receives a confirmation of the local change with no account credentials. Once that revocation
is recorded in account history, a separate private worker uses it to contact the provider and
retire older copies.

### Business logic

```mermaid
flowchart TD
  decision{"Is a local revocation recorded in account history?"} -->|Yes| accepted["Check provider settings, revoke resolved tokens and retire predating copies"]
  decision -->|No| other["Withhold provider contact until local revocation is saved"]
```

- Local revocation is recorded only while the member still has access and after checking
  membership and the refresh lock.
- Provider disconnection runs privately only after a local revocation is recorded and verified
  provider settings are checked, granting no member access or receipt.
- Private cleanup retires only matching credential copies that predate the local revocation.

[Revocation command and worker modules](src/README.md) · [Technical guide](README.robot.md)
