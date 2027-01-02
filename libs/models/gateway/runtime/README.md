# Gateway setup and usage

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model gateway](../README.md) › Gateway setup and usage

**Preparing Agent Gateway and accounting for its use**

Agent Gateway supplies its settings → **Prepare the launch and interpret gateway logs** → Agent Gateway starts the process and Budget receives usage

Operators need the gateway to start from a checked binary with the right routes. Reliable usage
records also stop a repeated log line from being saved as a second observation.

## Where it fits

Agent Gateway calls this library during startup and receives a launch command for the process
it starts. Its usage reader also uses the library to handle gateway logs, while the tool
delivery renderer uses it to build gateway configuration.

### Business logic

```mermaid
flowchart TD
  decision{"Has this log line already been recorded?"} -->|Yes| accepted["Keep the existing observation"]
  decision -->|No| other["Record the observation or report its usage"]
```

- Check the computer pass before asking Models to check the turn and its permissions.
- Send only provider usage reports to Budget and keep other evidence on the Gateway.

[Gateway runtime](src/README.md) · [Technical guide](README.robot.md)
