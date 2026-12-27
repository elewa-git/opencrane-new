# Prepare and confirm gateway tool settings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Gateway tool settings](../README.md) › Prepare and confirm gateway tool settings

**Publishing reviewed tool connections to the gateway**

A connection change is reviewed and saved → **Settings are prepared and checked against the gateway's receipt** → The caller delivers the settings or continues dispatch

A connection may change while its settings are being delivered. These checks stop a caller
relying on a route that has already been replaced.

## Where it fits

The gateway configuration worker uses this library when preparing settings for delivery. Model
dispatch uses the admission checks to confirm that a request matches a published route.

### Business logic

```mermaid
flowchart TD
  decision{"Does the receipt match the saved settings?"} -->|Yes| accepted["Continue the route checks"]
  decision -->|No| other["Refuse the route"]
```

- Each server added to the gateway settings must have its exact reviewed change.
- A newer saved replacement makes the earlier gateway confirmation unsuitable for that route.

[Gateway publication source](src/README.md) · [Gateway settings tests](test/README.md) · [Technical guide](README.robot.md)
