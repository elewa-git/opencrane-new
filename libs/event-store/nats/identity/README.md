# NATS identities and certificates

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [NATS event store access](../README.md) › NATS identities and certificates

**Preparing TLS credentials and isolated broker roles for setup**

Validate public user keys → **Issue credentials and build role config** → Apply setup to an isolated broker

Local stack maintainers and test authors need separated NATS roles and short-lived TLS
credentials before starting a broker. Accepting a seed key or copying administrative rights
would misuse private key material or weaken isolation between spending writes, commands and
offline restore.

## Where it fits

Development stack configuration invokes the certificate helper to generate a fresh CA and
short-lived credentials in a private directory. The single-silo role builder has no recorded
runtime caller and returns configuration data used by local test fixtures.

### Business logic

```mermaid
flowchart TD
  decision{"Is the key a valid public user NKey?"} -->|Yes| accepted["Continue setup"]
  decision -->|No| other["Reject the key"]
```

- Supplied keys must be public user keys with a valid NKey checksum, rejecting seed and account
  keys.
- Single-silo roles separate spending changes, ordinary commands and offline restore with
  private reply addresses and never copy administrative permissions from the installed role.

[Role and certificate helpers](src/README.md) · [Broker identity security tests](test/README.md) · [Technical guide](README.robot.md)
