# Provider and web relay routes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model gateway](../README.md) › Provider and web relay routes

**Preparing Agent Gateway settings**

Gateway settings are requested → **Provider and web relay routes are built** → The caller adds them to the gateway settings

Provider checks and web requests need separate, controlled paths. If the final web check were
skipped, a request could reach a relay the decision service had not selected.

## Where it fits

The [gateway runtime](../runtime/README.md) is the only caller of these route builders. It receives
route settings to include in the Agent Gateway configuration.

### Business logic

```mermaid
flowchart TD
  decision{"Is a decision service address available?"} -->|Yes| accepted["Include the web relay routes"]
  decision -->|No| other["Leave out the web relay routes"]
```

- Provider check routes are only for signed administrator checks.
- A web request may use only the private relay supplied after the decision service’s final
  check.

[Route builders](src/README.md) · [Technical guide](README.robot.md)
