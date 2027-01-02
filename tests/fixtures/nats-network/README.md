# Test credentials and network ports

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Test credentials and network ports

**Preparing safe, separate connections for local NATS tests**

A test setup needs an identity or a local port → **The fixture issues disposable credentials or holds a port** → The setup starts its test server with those values

Tests that share a machine can collide over ports or read unfinished credentials. Careful setup
spares developers from chasing failures unrelated to their change.

## Where it fits

The broker and cluster fixtures use these helpers during setup, as do local backup and
installation fixtures. They receive credentials or a port and use them to configure temporary
servers.

### Business logic

```mermaid
flowchart TD
  decision{"Does the test need its own authority?"} -->|Yes| accepted["Separate authority and identities"]
  decision -->|No| other["Shared test credentials"]
```

- Spending changes and offline restore use separate credentials
- A chosen port stays held until the test server is ready to start

[Credential and port helpers](test/README.md) · [Technical guide](README.robot.md)
