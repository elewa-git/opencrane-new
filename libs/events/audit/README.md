# Audit event records

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Audit event records

**Recording and reading back audit history**

An auditable event is described → **This package defines the audit record** → The main registry includes the definition

Someone reviewing past activity needs audit entries that keep a consistent shape. Shared
definitions let readers interpret an older entry in the same way as a recent one.

## Where it fits

The main event registry imports `auditEvents` directly. It receives the audit definitions and
includes them in the shared event catalogue.

### Business logic

- Audit definitions stay beside the audit events they describe
- Defining an audit record does not authorise the action it describes

[Audit definitions](src/README.md) · [Technical guide](README.robot.md)
