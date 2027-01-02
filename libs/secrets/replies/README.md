# Private Reply Reader

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Private Reply Reader

**Reading credential custody and provider replies safely**

Receive private reply → **Check size, token and shape** → Return validated fields

Oversized or unchecked responses from custody storage or providers can waste memory or pass
unexpected data into account logic. Bounding raw bytes before parsing restricts callers to the
exact fields their schema accepts.

## Where it fits

ChatGPT provider and response modules in Models alongside connection custody call this package
when reading private replies. They pass a validation schema and receive bounded text, decoded
tokens, metadata checks or validated payloads, allowing refusal paths to separate malformed
JSON from invalid shapes.

### Business logic

```mermaid
flowchart TD
  decision{"Does the reply fit the byte limit?"} -->|Yes| accepted["Decode and run caller checks"]
  decision -->|No| other["Reject before parsing"]
```

- Every credential reply, provider error or decoded credential is subject to a byte limit
  unless a protocol specifies another limit.
- Base64 tokens must be complete, non-empty and within the byte limit after decoding, and
  stored objects must carry every expected label and annotation.

[Custody Reply Parsing](src/README.md) · [Reply Reader Tests](test/README.md) · [Technical guide](README.robot.md)
