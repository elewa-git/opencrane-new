# Credential Text Detection

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Credential Text Detection

**Checking replies and values for leaked credential text**

Receive text to check → **Expand encodings and scan** → Report credential match

Private text can appear inside longer strings, partial copies or layered URL encodings that
plain equality checks miss. Expanding common encodings and scanning embedded fragments lets
callers spot leaked credential text even alongside malformed escapes.

## Where it fits

Agent gateway credential modules, Models ChatGPT response handling, OAuth identity, credential
verification and remote reply handling call this package. They supply credentials and candidate
text and use the resulting patterns or match check to detect copied private fragments.

### Business logic

```mermaid
flowchart TD
  decision{"Can an escape sequence be decoded?"} -->|Yes| accepted["Decode and check that layer"]
  decision -->|No| other["Keep malformed text and continue"]
```

- Scans check full credentials, embedded fragments, common encodings and each layer of URL
  encoding.
- Malformed escape sequences remain untouched while valid encoded parts of the same reply are
  still decoded and checked.

[Credential Pattern Matching](src/README.md) · [Technical guide](README.robot.md)
