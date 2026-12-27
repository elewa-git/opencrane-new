# Tool register and publication status

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Tool register and publication status

**Keeping an up-to-date register of tool servers**

Tool discoveries, reviews and receipts are recorded → **This package updates the register and publication history** → Server code reads the latest publication result

Administrators need to see whether a tool server is available and whether its latest
publication was confirmed. An older receipt must not make a newer request look complete.

## Where it fits

The operations projector includes the register in its selection to keep catalogue rows current.
The server's integration routes use the publication reader, which returns a recorded result or
an uncertain one.

### Business logic

```mermaid
flowchart TD
  decision{"Did the publication lookup succeed?"} -->|Yes| accepted["Return the recorded result"]
  decision -->|No| other["Return an uncertain result"]
```

- Each server shows its latest policy and availability.
- A receipt for an older publication cannot confirm a newer one.
- The previous server name and version remain when only the tool list changes.

[Tool register source](src/README.md) · [Tool register tests](test/README.md) · [Technical guide](README.robot.md)
