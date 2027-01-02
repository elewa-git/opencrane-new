# NATS event store access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Event Store](../README.md) › NATS event store access

**Connecting services and local stacks to the NATS event store**

Prepare TLS credentials and roles → **Establish verified NATS connections** → Exchange events with the store

Service maintainers and operators rely on shared transport and identity setup when reaching the
event store. Skipping TLS checks or timing controls risks unencrypted links and stalled reads.

## Where it fits

Server entry points, operations workers, backup utilities and development stack configuration
call into this area during startup or maintenance. They obtain configured credentials, NATS
connections or clock handles to interact with the event log.

## Packages

- [NATS connection and clock](connection/README.md)
- [NATS identities and certificates](identity/README.md)
