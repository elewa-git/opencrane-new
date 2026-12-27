# Tool and connection records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool and connection records

**Keeping a history of tools, connections and shared access**

A tool, connection or access change needs a record → **This package pairs each record with its validator** → The main registry includes the definitions

Administrators need to trace how a tool was published or how access to a shared resource
changed. Checking each record against its own validator helps readers rebuild that history
consistently.

## Where it fits

The main event registry imports `mcpEvents` directly. It receives the tool, connection and
access definitions and includes them in the shared event catalogue.

### Business logic

- Every tool, connection and access record has a matching validator
- A valid access record does not grant permission by itself

[Tool record definitions](src/README.md) · [Technical guide](README.robot.md)
