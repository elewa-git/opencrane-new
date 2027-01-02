# Model requests

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model requests

**Checking what an assistant asks a model to do**

A streaming model request arrives → **Its model choice, format and local tools are checked** → The checked request moves to model selection and admission

A model may ask to use a tool on the member's computer. Matching that call to the tools offered
stops an unoffered tool from being treated as a valid choice.

## Where it fits

The main Models library uses these checks when examining decision context and native tool
calls. The ChatGPT link uses the same definitions to keep personal replies consistent with the
checked request.

### Business logic

```mermaid
flowchart TD
  decision{"Was the tool offered on this request?"} -->|Yes| accepted["Match the call to that tool"]
  decision -->|No| other["Do not match the call"]
```

- A local tool call must match a tool offered on the same request.
- Retired models are not supported request choices.

[Request source](src/README.md) · [Technical guide](README.robot.md)
